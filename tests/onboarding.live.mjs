import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {fixture} from './live.mjs'
import {evidence} from './evidence.mjs'

test('compiled startup and fresh-account onboarding through reviewed listing, booking and cancellation',{timeout:60000},async t=>{
  const {uri,store}=await fixture(t)
  assert.ok(uri.startsWith('mongodb://127.0.0.1:'),'Local isolated test only')
  const socket=createServer().listen(0,'127.0.0.1')
  await once(socket,'listening');const port=socket.address().port
  await new Promise(r=>socket.close(r))
  const base='http://127.0.0.1:3000',origin='http://127.0.0.1:'+port
  const env={...process.env,...parseEnv(readFileSync('.env.example','utf8')),NODE_ENV:'test',PORT:String(port),
    MONGODB_URI:uri,MONGODB_DB_NAME:'caresync_test',CLIENT_URL:base,ALLOWED_ORIGINS:base,
    JWT_SECRET:randomBytes(32).toString('base64url'),LOG_LEVEL:'error',CARESYNC_PUBLICATION:'trusted-steward'}
  const admin={email:randomUUID()+'@example.test',fullName:'Synthetic Admin',password:randomUUID()+'Aa'}
  async function cli(file,args,input,extra={}){
    const p=spawn(process.execPath,[file,...args],{env:{...env,...extra},windowsHide:true,stdio:['pipe','pipe','pipe']})
    let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x)
    p.stdin.end(JSON.stringify(input));const [code]=await once(p,'exit');return {code,out,err}
  }
  assert.equal((await cli('dist/bootstrap.js',[],admin,{CARESYNC_BOOTSTRAP:'first-admin'})).code,0)
  const api=spawn(process.execPath,['dist/server.js'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']})
  t.after(async()=>{if(api.exitCode===null){const exit=once(api,'exit');api.kill();await exit}})
  const deadline=Date.now()+12000
  while(true){try{if((await fetch(origin+'/api/health')).ok)break}catch{}
    if(api.exitCode!==null||Date.now()>deadline)throw Error('Compiled server failed to start')
    await new Promise(r=>setTimeout(r,150))}
  async function call(path,method='GET',data,cookie){
    const response=await fetch(origin+'/api/'+path,{method,headers:{Origin:base,'Content-Type':'application/json','X-CareSync':'1',...(cookie?{Cookie:cookie}:{})},body:data===undefined?undefined:JSON.stringify(data)})
    const result=await response.json();return {status:response.status,data:result.data,cookie:response.headers.get('set-cookie')?.split(';')[0]}
  }
  async function login(actor){const r=await call('auth/login','POST',{email:actor.email,password:actor.password});assert.equal(r.status,200);assert.ok(r.cookie);return r.cookie}
  const adminCookie=await login(admin)
  const person=role=>({email:randomUUID()+'@example.test',fullName:'Synthetic '+role,password:randomUUID()+'Aa',role})
  const doctor=person('DOCTOR'),patient=person('PATIENT'),operator=person('CLINIC_OPERATOR')
  const applicant=await call('auth/register','POST',{...doctor,...evidence});assert.equal(applicant.status,201)
  assert.equal((await call('auth/login','POST',{email:doctor.email,password:doctor.password})).status,401)
  assert.equal((await call('admin/users/'+applicant.data.id+'/credential','GET',undefined,adminCookie)).status,200)
  assert.equal((await call('admin/users/'+applicant.data.id+'/status','PATCH',{accountStatus:'active',confirmed:true,evidenceAt:(await call('admin/users/'+applicant.data.id+'/credential','GET',undefined,adminCookie)).data.submittedAt},adminCookie)).status,200)
  const docCookie=await login(doctor)
  assert.equal((await call('availability','GET',undefined,docCookie)).status,404)
  assert.equal((await call('admin/clinics','POST',{name:'Synthetic Clinic',description:'Test clinic',city:'Dhaka',address:'Test Street',timeZone:'Not/AZone'},adminCookie)).status,400)
  const c=await call('admin/clinics','POST',{name:'Synthetic Clinic',description:'Test clinic',city:'Dhaka',address:'Test Street',timeZone:'Asia/Dhaka'},adminCookie)
  assert.equal(c.status,201)
  assert.equal((await call('doctor/profile','PATCH',{professionalName:'Synthetic Doctor',biography:'Training profile',
    specialization:'Cardiology',years:4,qualifications:['Synthetic qualification'],conditions:['Test condition']},docCookie)).status,200)
  assert.equal((await call('doctor/onboarding-status','GET',undefined,docCookie)).data.eligible,false)
  const inspected=await cli('dist/publish.js',['inspect'],{email:doctor.email});assert.equal(inspected.code,0,inspected.err)
  const snapshot=JSON.parse(inspected.out);assert.equal(snapshot.published,false);assert.equal(snapshot.clinics[0].id,c.data._id)
  const input={profileId:snapshot.profileId,expectedUpdatedAt:snapshot.updatedAt,department:'Cardiology',feeCents:1250,clinicIds:[c.data._id],reviewed:true}
  assert.notEqual((await cli('dist/publish.js',['publish'],{...input,reviewed:false})).code,0)
  assert.equal((await call('admin/publication','POST',input,docCookie)).status,403)
  assert.equal((await call('admin/publication','POST',input,adminCookie)).status,200)
  assert.equal((await call('admin/publication','POST',input,adminCookie)).status,409)
  assert.equal((await call('doctor/onboarding-status','GET',undefined,docCookie)).data.eligible,true)
  assert.equal(await store.publications.countDocuments({profileId:snapshot.profileId}),1)
  assert.notEqual((await cli('dist/publish.js',['publish'],input)).code,0,'Stale review must fail')
  const at=new Date(Math.ceil((Date.now()+86400000)/1800000)*1800000).toISOString()
  assert.equal((await call('availability','POST',{clinicId:c.data._id,at},docCookie)).status,201)
  const listing=await call('specialists/'+snapshot.profileId);assert.equal(listing.status,200);assert.equal(listing.data.offers.length,1)
  const pending=await call('auth/register','POST',operator);assert.equal(pending.status,201)
  assert.equal((await call('admin/users/'+pending.data.id+'/status','PATCH',{accountStatus:'active'},adminCookie)).status,200)
  assert.equal((await call('admin/clinics/'+c.data._id+'/operators','POST',{userId:pending.data.id},adminCookie)).status,200)
  const operatorCookie=await login(operator)
  assert.equal((await call('analytics/operator','GET',undefined,operatorCookie)).status,200)
  assert.equal((await call('auth/register','POST',patient)).status,201)
  const patientCookie=await login(patient)
  const offer=listing.data.offers[0],details={profileId:snapshot.profileId,slotId:offer.slotId,terms:offer.terms,requestId:randomUUID()}
  const booked=await call('appointments','POST',details,patientCookie);assert.equal(booked.status,201);assert.equal(booked.data.state,'confirmed')
  assert.equal((await call('appointments','POST',details,patientCookie)).status,200)
  assert.equal((await call('appointments','POST',{...details,requestId:randomUUID()},patientCookie)).status,409)
  assert.equal((await call('appointments','GET',undefined,operatorCookie)).status,403)
  assert.equal((await call('appointments/'+booked.data.reference,'PATCH',{state:'cancelled'},patientCookie)).status,200)
  assert.equal((await store.appointments.findOne({_id:booked.data.reference})).state,'cancelled')
  assert.equal((await call('specialists/'+snapshot.profileId)).data.offers.length,0,'Cancelled slot requires doctor to offer it again')
  assert.equal((await call('availability','POST',{clinicId:c.data._id,at},docCookie)).status,201)
  assert.equal((await call('specialists/'+snapshot.profileId)).data.offers.length,1)
})
