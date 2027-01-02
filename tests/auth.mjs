import {evidence} from './evidence.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer,request} from 'node:http'
import {randomUUID} from 'node:crypto'
import {parseEnv} from 'node:util'
import {readFileSync} from 'node:fs'
import {liveStore,testTarget} from './live.mjs'
import {memory} from './store.mjs'
import {config} from '../src/config.ts'
import {createApp} from '../src/app.ts'
import {register,digest} from '../src/auth.ts'
import {doctor,user,clinic,membership} from '../src/models.ts'

const env=parseEnv(readFileSync('.env.example','utf8'))
const origin=env.CLIENT_URL
const password=randomUUID()+'Aa'
const person=(role='PATIENT',email='test@example.org')=>({fullName:'Test User',email,password,role})
async function setup(t,production=false){
  const store=process.env.CARESYNC_LIVE==='1'?await liveStore(t):memory(),mail=[]
  const server=createApp({...config(env),production,level:'error'},store,async(email,link)=>{mail.push({email,link})}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  async function call(path,body,cookie='',method=body?'POST':'GET',extra={}){
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method,headers:{origin,cookie,'Content-Type':'application/json','X-CareSync':'1',...extra},
      body:body?JSON.stringify(body):undefined})
    const text=await response.text()
    assert.doesNotMatch(text,/passwordHash|resetHash|resetExpires|argon2id|mongodb:|sessionId|bootstrapAdmin|reset#token=|\"token\"/i)
    assert.ok(!text.includes(password))
    return {status:response.status,...(text?JSON.parse(text):{}),headers:response.headers,
      cookie:response.headers.get('set-cookie')?.split(';')[0]}
  }
  const login=async(email='test@example.org',pw=password)=>call('auth/login',{email,password:pw})
  return {store,mail,call,login}
}

test('one-time bootstrap excludes role input and concurrent additional admins',async t=>{
  const {store,login,call}=await setup(t)
  const input={email:'first@example.org',fullName:'Initial Administrator',password}
  await assert.rejects(register(store,{...input,role:'ADMIN'},true))
  const provision=email=>register(store,{...input,email},true)
  const attempts=await Promise.allSettled([provision(input.email),provision('second@example.org')])
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(attempts.find(x=>x.status==='rejected').reason.status,409)
  await assert.rejects(provision('third@example.org'),{status:409})
  assert.equal(await store.users.countDocuments(),1)
  const admin=await store.users.findOne({role:'ADMIN'})
  const {cookie}=await login(admin.normalizedEmail)
  assert.equal((await call('admin/applications',null,cookie)).status,200)
})

test('test database guard rejects unsafe or missing targets',()=>{
  const uri='mongodb://127.0.0.1/caresync_test'
  assert.equal(testTarget({TEST_MONGODB_URI:uri}),uri)
  for(const env of [{TEST_MONGODB_URI:''},{NODE_ENV:'production'},{MONGODB_URI:uri},
    {MONGODB_DB_NAME:'caresync_test'},{TEST_MONGODB_URI:uri.replace('_test','')},
    {TEST_MONGODB_URI:uri+'?tls=false'}])assert.throws(()=>testTarget({TEST_MONGODB_URI:uri,...env}))
  assert.throws(()=>config({...parseEnv(readFileSync('.env.example','utf8')),MONGODB_DB_NAME:'caresync_test'}))
})

test('strict model and environment validation',()=>{
  for(const model of [doctor,user,clinic,membership])assert.equal(model.safeParse({_id:'bad'}).success,false)
  for(const change of [{MONGODB_URI:''},{MONGODB_DB_NAME:'a.b'},{PASSWORD_RESET_TTL:'0'},
    {SESSION_TTL_SECONDS:'90000'},{NODE_ENV:'production',ALLOWED_ORIGINS:'https://ui.example',CLIENT_URL:'https://ui.example'}])
    assert.throws(()=>config({...env,...change}))
})

test('registration, normalization, duplicate, injection and mass assignment',async t=>{
  const {store,call}=await setup(t)
  for(const patch of [{role:'ADMIN'},{verified:true},{userId:randomUUID()},{email:'not-valid'},
    {password:'aB1'},{email:{$ne:null}},{fullName:'<script>'},{accountStatus:'active'}])
    assert.equal((await call('auth/register',{...person(),...patch})).status,400)
  const results=await Promise.all([person(),person('PATIENT',' TEST@Example.Org ')].map(p=>call('auth/register',p)))
  assert.deepEqual(results.map(x=>x.status).sort(),[201,409])
  assert.equal(await store.users.countDocuments(),1)
  assert.equal((await store.users.findOne({})).normalizedEmail,'test@example.org')
  assert.match((await store.users.findOne({})).passwordHash,/^argon2id-v1:/)
})
test('session lifecycle, generic errors and account state',async t=>{
  const {store,call,login}=await setup(t)
  await call('auth/register',person())
  const unknown=await login('missing@example.org')
  assert.equal(unknown.status,401)
  assert.equal((await login(undefined,'wrong')).message,unknown.message)
  const {cookie,headers}=await login()
  assert.equal(cookie.split('.').length,3)
  assert.equal((await call('auth/me',null,cookie+'x')).status,401)
  assert.match(headers.get('set-cookie'),/HttpOnly.*SameSite=Lax/)
  assert.equal((await call('auth/me',null,cookie)).data.role,'PATIENT')
  assert.equal((await call('auth/me?role=ADMIN',null,cookie)).status,400)
  assert.equal((await call('auth/me',null,'caresync='+'a'.repeat(43))).status,401)
  assert.equal((await call('auth/me',null,'caresync=bad')).status,401)
  assert.equal((await store.sessions.findOne({}))._id,digest(cookie.split('=')[1]))
  const out=await call('auth/logout',{},cookie)
  assert.match(out.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/)
  assert.equal((await call('auth/me',null,cookie)).status,401)
  const next=await login()
  await store.sessions.updateOne({},{$set:{expiresAt:new Date(0)}})
  assert.equal((await call('auth/me',null,next.cookie)).status,401)
  await store.users.updateOne({},{$set:{accountStatus:'suspended'}})
  assert.equal((await login()).message,unknown.message)
})
test('private reset requests, expiry, concurrent single use and all-session revocation',async t=>{
  const {store,call,mail,login}=await setup(t)
  const {email}=person()
  await call('auth/register',person())
  const sessions=[await login(),await login()]
  const ask=email=>call('auth/forgot-password',{email})
  const miss=await ask('missing@example.org')
  assert.equal(miss.status,202)
  assert.equal((await ask(email)).data,miss.data)
  const token=()=>mail.at(-1).link.split('#token=')[1]
  assert.equal((await store.users.findOne({})).resetHash,digest(token()))
  const change=(grant=token())=>call('auth/reset-password',{token:grant,password:password+'x'})
  await store.users.updateOne({},{$set:{resetExpires:new Date(0)}})
  assert.equal((await change()).status,400)
  await Promise.all([ask(email),ask(email)])
  const latest=(await store.users.findOne({})).resetHash
  const grants=mail.slice(-2).map(m=>m.link.split('#token=')[1])
  assert.equal(grants.filter(g=>digest(g)===latest).length,1)
  const stale=grants.find(g=>digest(g)!==latest)
  assert.equal((await call('auth/reset-password',{token:stale,password:password+'x'})).status,400)
  const active=grants.find(g=>digest(g)===latest)
  assert.deepEqual((await Promise.all([change(active),change(active)])).map(x=>x.status).sort(),[200,400])
  for(const s of sessions)assert.equal((await call('auth/me',null,s.cookie)).status,401)
  assert.equal((await login()).status,401)
  assert.equal((await login(email,password+'x')).status,200)
})
test('CSRF, credentialed preflight, CORS and rate limiting',async t=>{
  const {call,login}=await setup(t)
  for(const headers of [{origin:'https://denied.example'},{origin:''},{'X-CareSync':''}]){
    assert.equal((await call('auth/register',person(),'','POST',headers)).status,403)
  }
  const pre=await call('auth/login',null,'','OPTIONS',{'Access-Control-Request-Method':'POST'})
  assert.equal(pre.status,204)
  assert.equal(pre.headers.get('access-control-allow-credentials'),'true')
  assert.equal(pre.headers.get('access-control-allow-origin'),origin)
  for(let i=0;i<10;i++)assert.equal((await login()).status,401)
  assert.equal((await login()).status,429)
})

test('four roles and anonymous access across all protected endpoints',async t=>{
  const {store,call,login}=await setup(t)
  const add=async role=>{
    const input=person(role==='ADMIN'?'PATIENT':role,role.toLowerCase()+'@example.org')
    if(role==='DOCTOR')Object.assign(input,evidence)
    if(role==='ADMIN')delete input.role
    const profile=await register(store,input,role==='ADMIN')
    return {...input,id:profile.id}
  }
  const admin=await add('ADMIN'),patient=await add('PATIENT'),doctor=await add('DOCTOR'),operator=await add('CLINIC_OPERATOR')
  const root=(await login(admin.email)).cookie
  const patch=(path,body,cookie)=>call(path,body,cookie,'PATCH')
  const patientCookie=(await login(patient.email)).cookie
  const evidencePath='admin/users/'+doctor.id+'/credential'
  assert.equal((await call(evidencePath,null,patientCookie)).status,403)
  assert.equal((await call(evidencePath,null,root)).data.licenseNumber,evidence.licenseNumber)
  assert.equal((await patch('auth/avatar',{avatar:'not an image'},patientCookie)).status,400)
  assert.equal((await patch('auth/avatar',{avatar:evidence.credential},patientCookie)).status,200)
  assert.ok((await call('auth/profile',null,patientCookie)).data.avatar)
  assert.equal((await call('auth/profile',null,root)).data.avatar,undefined)
  const status=id=>'admin/users/'+id+'/status'
  for(const u of [operator,doctor]){
    assert.equal((await login(u.email)).status,401)
    const approval={accountStatus:'active'}
    if(u===doctor){
      assert.equal((await patch(status(u.id),approval,root)).status,409)
      approval.confirmed=true
      approval.evidenceAt=(await call('admin/users/'+u.id+'/credential',null,root)).data.submittedAt
    }
    assert.equal((await patch(status(u.id),approval,root)).status,200)
  }
  const cookies=['',(await login(patient.email)).cookie,(await login(doctor.email)).cookie,(await login(operator.email)).cookie,root]
  for(const [i,c] of cookies.entries()){
    const result=await call('doctor/onboarding-status',null,c)
    assert.equal(result.status,[401,403,200,403,403][i])
    if(i===2){assert.equal(result.data.eligible,false);assert.equal(JSON.stringify(result.data).includes('document'),false)}
    if(i!==4)assert.equal((await call('admin/publication',{},c)).status,i?403:401)
  }
  assert.equal((await call('admin/clinics',{name:'Incomplete',description:'Test'},root)).status,400)
  const make=cookie=>call('admin/clinics',{name:'Test clinic',description:'Test',city:'Dhaka',address:'Test street',timeZone:'Asia/Dhaka'},cookie)
  const clinic=(await make(root)).data,other=(await make(root)).data
  const assign=(cookie,userId=operator.id)=>call('admin/clinics/'+clinic._id+'/operators',{userId},cookie)
  assert.equal((await assign(root,patient.id)).status,404)
  assert.equal((await assign(root)).status,200)
  await store.doctors.updateOne({userId:doctor.id},{$set:{listing:{clinicIds:[clinic._id]}}})
  assert.equal((await patch('admin/clinics/'+clinic._id+'/status',{status:'suspended'},root)).status,409)
  await store.doctors.updateOne({userId:doctor.id},{$set:{listing:{feeCents:4500}}})
  assert.equal((await patch('admin/clinics/'+clinic._id+'/status',{status:'suspended'},root)).status,200)
  assert.equal(await store.operators.countDocuments({clinicId:clinic._id}),0)
  assert.equal((await patch('admin/clinics/'+clinic._id+'/status',{status:'active'},root)).status,200)
  assert.equal((await assign(root)).status,200)
  await store.doctors.updateOne({userId:doctor.id},{$set:{published:true,listing:{feeCents:4500}}})
  assert.equal((await patch('doctors/'+doctor.id,{biography:'Test',published:true},cookies[2])).status,400)
  assert.equal((await patch('doctors/'+doctor.id,{biography:'Test',listing:{}},cookies[2])).status,400)
  const edited=await patch('doctors/'+doctor.id,{biography:'Updated'},cookies[2])
  assert.equal(edited.data.listing,undefined)
  assert.equal((await store.doctors.findOne({userId:doctor.id})).published,false)
  const cases=[
    [c=>call('auth/me',null,c),[401,200,200,200,200]],
    [c=>patch('auth/me',{fullName:'Updated Name'},c),[401,200,200,200,200]],
    [c=>patch('doctors/'+doctor.id,{biography:'Profile'},c),[401,403,200,403,200]],
    [c=>patch('clinics/'+clinic._id,{description:'Updated'},c),[401,403,403,200,200]],
    [c=>call('admin/applications',null,c),[401,403,403,403,200]],
    [make,[401,403,403,403,201]],[c=>assign(c),[401,403,403,403,200]],
    [c=>patch(status(patient.id),{accountStatus:'suspended'},c),[401,403,403,403,200]]
  ]
  for(const [run,expected] of cases){
    for(const [i,c] of cookies.entries())assert.equal((await run(c)).status,expected[i])
  }
  assert.equal((await call('auth/me',null,cookies[1])).status,401)
  assert.equal((await patch('doctors/'+admin.id,{biography:'X'},cookies[2])).status,403)
  assert.equal((await patch('doctors/'+doctor.id,{biography:'X',verificationStatus:'verified'},cookies[2])).status,400)
  assert.equal((await patch('auth/me',{fullName:'Spoof',userId:admin.id},cookies[2])).status,400)
  assert.equal((await patch('clinics/'+other._id,{description:'X'},cookies[3])).status,403)
  assert.equal((await patch('clinics/bad',{description:'X'},root)).status,400)
})

test('production cookie scope and fail-closed configuration',async t=>{
  const {call,login}=await setup(t,true)
  await call('auth/register',person())
  const result=await login()
  const header=result.headers.get('set-cookie')
  assert.match(header,/^__Host-caresync=/)
  for(const attribute of ['Secure','Path=/','HttpOnly','SameSite=Lax'])assert.ok(header.includes(attribute))
  assert.doesNotMatch(header,/Domain=/i)
  const prod={...env,NODE_ENV:'production',DEPLOYMENT_ENV:'production',PASSWORD_RECOVERY_MODE:'enabled',CLIENT_URL:'https://ui.example',ALLOWED_ORIGINS:'https://ui.example',
    JWT_SECRET:randomUUID()+randomUUID(),RESET_WEBHOOK_URL:'https://fixture-mail.example.edu/deliver',RESET_WEBHOOK_KEY:randomUUID()}
  assert.equal(config(prod).production,true)
  for(const changes of [{MONGODB_URI:'mongodb://host/?tls=false'},{RESET_WEBHOOK_URL:'http://provider.example'},
    {ALLOWED_ORIGINS:'*'},{RESET_WEBHOOK_KEY:''}])assert.throws(()=>config({...prod,...changes}))
})

test('provider transport and safe database failure',async t=>{
  const {createServer}=await import('node:http')
  const {delivery}=await import('../src/auth.ts')
  const key=randomUUID()
  let payload
  const sink=createServer(async(req,res)=>{
    let text=''
    for await(const chunk of req)text+=chunk
    if(req.headers.authorization==='Bearer '+key)payload=JSON.parse(text)
    res.writeHead(204).end()
  }).listen(0,'127.0.0.1')
  await once(sink,'listening')
  t.after(()=>sink.close())
  const send=delivery({webhook:'http://127.0.0.1:'+sink.address().port,key})
  await send('local@example.org','https://ui.example/reset#token=fixture')
  assert.equal(payload.email,'local@example.org')
  assert.equal(payload.link,'https://ui.example/reset#token=fixture')
  const {store,login}=await setup(t)
  store.users.findOne=()=>{throw Error('mongodb://private.example')}
  const failed=await login()
  assert.equal(failed.status,500)
  assert.equal(failed.message,'Internal error')
})




test('signed session claims expire and only validate with their issuing key',async()=>{
  const {issueSession,sessionSubject}=await import('../src/auth.ts')
  const key=randomUUID()+randomUUID(),subject=randomUUID(),now=1700000000000
  const jwt=issueSession(subject,key,60000,now)
  assert.equal(sessionSubject(jwt,key,now),subject)
  assert.equal(sessionSubject(jwt,key,now+60000),null)
  assert.equal(sessionSubject(jwt,key,now-1000),null)
  assert.equal(sessionSubject(jwt,randomUUID(),now),null)
})


test('authenticated request disconnected before rate limiting does not reach the route', {timeout:10000}, async t=>{
  // Real loopback connection, with only the session lookup deliberately delayed.
  const store=memory(),settings={...config(env),level:'error'}
  const {issueSession}=await import('../src/auth.ts')
  const userId=randomUUID(),token=issueSession(userId,settings.jwtKey,60000)
  store.users.insertOne({_id:userId,version:0,accountStatus:'active',role:'PATIENT',fullName:'Fixture Patient'})
  store.sessions.insertOne({_id:digest(token),userId,version:0,expiresAt:new Date(Date.now()+60000)})
  const entered=Promise.withResolvers(),resume=Promise.withResolvers(),closed=Promise.withResolvers()
  const originalSession=store.sessions.findOne,originalUser=store.users.findOne
  let delay=true,profileReads=0,ipOnClose
  store.sessions.findOne=async query=>{
    if(delay){entered.resolve();await resume.promise}
    return originalSession(query)
  }
  store.users.findOne=query=>{
    const row=originalUser(query)
    return row&&new Proxy(row,{get(target,prop){if(prop==='fullName')profileReads++;return Reflect.get(target,prop)}})
  }
  const app=createApp(settings,store)
  const errors=[]
  t.mock.method(console,'error',(...args)=>errors.push(args.map(String).join(' ')))
  const server=createServer((req,res)=>{
    if(delay)res.once('close',()=>{ipOnClose=req.ip;closed.resolve()})
    app(req,res)
  }).listen(0,'127.0.0.1')
  t.after(()=>{resume.resolve();server.closeAllConnections();server.close()})
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/api/auth/profile'
  const cookie='caresync='+token
  const req=request(url,{headers:{cookie}})
  req.on('error',()=>{})
  req.end()
  await entered.promise
  req.destroy()
  await closed.promise
  assert.equal(ipOnClose,undefined,'Express loses the remote address when the socket closes')
  delay=false
  resume.resolve()
  // Complete the resumed authentication/middleware microtask chain.
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(errors,[],'disconnected request must not enter the limiter with an absent IP')
  assert.equal(profileReads,0,'disconnected request must not invoke the profile handler')
  const response=await fetch(url,{headers:{cookie}})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('ratelimit-limit'),'120')
  assert.equal(response.headers.get('ratelimit-remaining'),'119')
  assert.equal((await response.json()).data.fullName,'Fixture Patient')
  assert.equal(app.get('trust proxy'),false)
  // Forwarded addresses cannot bypass the existing IP-based quota.
  for(let i=0;i<119;i++){
    const nextResponse=await fetch(url,{headers:{cookie,'X-Forwarded-For':'192.0.2.'+(i+1)}})
    assert.equal(nextResponse.status,200)
    await nextResponse.json()
  }
  const denied=await fetch(url,{headers:{cookie,'X-Forwarded-For':'198.51.100.1'}})
  assert.equal(denied.status,429)
  assert.equal((await denied.json()).message,'Too many attempts. Try again later.')

})
