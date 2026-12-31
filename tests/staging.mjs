import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {request} from 'node:http'
import {randomUUID,randomBytes} from 'node:crypto'
import {config} from '../src/config.ts'
import {createApp} from '../src/app.ts'
import {bindHost} from '../src/listener.ts'
import {initializeConnected,connect} from '../src/database.ts'
import {assertTransactionTopology,assertStagingIdentity,stagingClient,stagingDatabase,stagingUser} from '../src/staging.ts'
import {memory} from './store.mjs'
import {stagingEnv} from './staging-fixture.mjs'

test('staging fails closed on database, URI identity, deployment mode, origin and webhook drift',async()=>{
  const env=stagingEnv()
  assert.equal(config(env).staging,true)
  assert.equal(config(env).recoveryDisabled,true)
  for(const changes of [
    {DEPLOYMENT_ENV:''},{DEPLOYMENT_ENV:'production'},{NODE_ENV:'development'},
    {MONGODB_DB_NAME:'caresync'},{MONGODB_DB_NAME:'caresync_test'},{MONGODB_DB_NAME:'caresync_staging_copy'},
    {MONGODB_URI:env.MONGODB_URI.replace(stagingUser+':','admin:')},
    {MONGODB_URI:env.MONGODB_URI.replace('/caresync_staging','/caresync')},
    {MONGODB_URI:env.MONGODB_URI.replace('/caresync_staging','/')},
    {MONGODB_URI:env.MONGODB_URI.replace('authSource=admin','authSource=other')},
    {MONGODB_URI:env.MONGODB_URI+'&tls=false'},
    {MONGODB_URI:env.MONGODB_URI+'&tlsAllowInvalidCertificates=true'},
    {MONGODB_URI:'mongodb://caresync_staging:synthetic-unused@127.0.0.1/caresync_staging'},
    {ALLOWED_ORIGINS:stagingClient+',https://other.example'},
    {ALLOWED_ORIGINS:'*'},{CLIENT_URL:'https://other.example'},
    {PUBLIC_API_ORIGIN:'https://other.example'},
    {PASSWORD_RECOVERY_MODE:'enabled'},{PASSWORD_RECOVERY_MODE:''},
    {RESET_WEBHOOK_URL:'https://dummy.invalid/reset'},{RESET_WEBHOOK_KEY:randomUUID()},
    {RENDER_TRUSTED_PROXY_IPS:'0.0.0.0'},{RENDER_TRUSTED_PROXY_IPS:'10.0.0.0/8'}
  ])assert.throws(()=>config({...env,...changes}),undefined,JSON.stringify(Object.keys(changes)))
  // Defense in depth: direct connect rejects a tampered settings object without opening a connection.
  await assert.rejects(connect({...config(env),database:'caresync'}),/Unapproved staging database target/)
})

test('production cannot disable recovery or use obvious dummy delivery config',()=>{
  const env=stagingEnv({DEPLOYMENT_ENV:'production',PASSWORD_RECOVERY_MODE:'enabled',CLIENT_URL:'https://app.example.org',
    ALLOWED_ORIGINS:'https://app.example.org',PUBLIC_API_ORIGIN:'',
    MONGODB_DB_NAME:'synthetic_production_fixture',MONGODB_URI:'mongodb://fixture.invalid/synthetic_production_fixture',
    RESET_WEBHOOK_URL:'https://fixture-mail.abirhossan.com/reset',RESET_WEBHOOK_KEY:randomBytes(32).toString('base64url')})
  assert.equal(config(env).recoveryDisabled,false)
  for(const overrides of [{PASSWORD_RECOVERY_MODE:'disabled'},{RESET_WEBHOOK_URL:''},{RESET_WEBHOOK_KEY:''},
    {RESET_WEBHOOK_URL:'https://dummy.invalid/reset'},{RESET_WEBHOOK_URL:'https://example.com/reset'},{RESET_WEBHOOK_URL:'https://fixture-mail.abirhossan.com/reset?'},
    {RESET_WEBHOOK_URL:'https://127.0.0.1/reset'},{RESET_WEBHOOK_KEY:'dummy-'+randomUUID()}])
    assert.throws(()=>config({...env,...overrides}))
})

test('transaction topology and restricted authenticated user before any index mutation',async()=>{
  const hello={setName:'fixture',isWritablePrimary:true,logicalSessionTimeoutMinutes:30,maxWireVersion:21}
  const identity={authInfo:{authenticatedUsers:[{user:stagingUser,db:'admin'}],
    authenticatedUserRoles:[{role:'readWrite',db:stagingDatabase}]}}
  assert.doesNotThrow(()=>assertTransactionTopology(hello))
  assert.doesNotThrow(()=>assertTransactionTopology({...hello,setName:undefined,msg:'isdbgrid'}))
  for(const invalid of [{}, {...hello,setName:undefined}, {...hello,isWritablePrimary:false}, {...hello,logicalSessionTimeoutMinutes:undefined}])
    assert.throws(()=>assertTransactionTopology(invalid))
  assert.doesNotThrow(()=>assertStagingIdentity(identity))
  const broad={authInfo:{...identity.authInfo,authenticatedUserRoles:[...identity.authInfo.authenticatedUserRoles,{role:'readWriteAnyDatabase',db:'admin'}]}}
  assert.throws(()=>assertStagingIdentity(broad))
  for(const [h,i] of [[{},identity],[hello,broad]]){
    let indexWork=false
    const client={db(name){if(name==='admin')return {command:async command=>command.hello?h:i};indexWork=true;throw Error('unexpected index work')}}
    await assert.rejects(initializeConnected(client,config(stagingEnv())))
    assert.equal(indexWork,false)
  }
  const operations=[]
  const fakeCollection={createIndex:async()=>{operations.push('index')},createIndexes:async()=>{operations.push('indexes')}}
  const client={db(name){
    if(name==='admin')return {command:async command=>{operations.push(command.hello?'hello':'identity');return command.hello?hello:identity}}
    assert.equal(name,stagingDatabase)
    return {client:{},command:async()=>{operations.push('ping')},collection:()=>fakeCollection}
  }}
  await initializeConnected(client,config(stagingEnv()))
  assert.deepEqual(operations.slice(0,3),['hello','identity','ping'])
  assert.ok(operations.includes('index')&&operations.includes('indexes'))
})

async function launch(t,settings,store=memory(),send,ready){
  const app=createApp(settings,store,send,ready)
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening');t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port+'/api'
  const call=(path,body,cookie='',extra={})=>fetch(base+path,{method:body?'POST':'GET',
    headers:{Origin:stagingClient,'X-CareSync':'1','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...extra},
    ...(body?{body:JSON.stringify(body)}:{})})
  return {server,call,app}
}

test('staging auth CORS, production cookie attributes, session persistence, logout revocation and recovery disabled',async t=>{
  const store=memory();let sent=0
  const {call}=await launch(t,config(stagingEnv()),store,async()=>{sent++})
  const credentials={email:'stage-user@example.test',password:randomUUID()+'Aa'}
  assert.equal((await call('/auth/register',{...credentials,fullName:'Synthetic Staging User'})).status,201)
  const login=await call('/auth/login',credentials)
  assert.equal(login.status,200)
  assert.equal(login.headers.get('access-control-allow-origin'),stagingClient)
  assert.equal(login.headers.get('access-control-allow-credentials'),'true')
  const header=login.headers.get('set-cookie')
  for(const flag of ['__Host-caresync=','Secure','HttpOnly','SameSite=Lax','Path=/'])assert.ok(header.includes(flag))
  assert.doesNotMatch(header,/domain=/i)
  const cookie=header.split(';')[0]
  assert.equal((await call('/auth/me',undefined,cookie)).status,200)
  assert.equal((await call('/auth/me',undefined,cookie,{Origin:'https://evil.example'})).status,403)
  assert.equal((await call('/capabilities').then(r=>r.json())).data.recovery,false)
  for(const email of [credentials.email,'unknown@example.test']){
    const recovery=await call('/auth/forgot-password',{email})
    assert.equal(recovery.status,503)
    assert.deepEqual(await recovery.json(),{success:false,message:'Password recovery delivery is unavailable'})
  }
  assert.equal((await call('/auth/reset-password',{token:'invalid',password:credentials.password})).status,503)
  assert.equal(sent,0);assert.equal(store.users.rows[0].resetHash,undefined)
  const logout=await call('/auth/logout',{},cookie)
  assert.equal(logout.status,200);assert.match(logout.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/)
  assert.equal((await call('/auth/me',undefined,cookie)).status,401)
  assert.equal(store.sessions.rows.length,0)
})

test('liveness independent of readiness; bounded sanitized failure and recovery',async t=>{
  let probes=0,state='ok'
  const {call}=await launch(t,config(stagingEnv()),memory(),undefined,async()=>{
    probes++
    if(state==='bad')throw Error('sensitive details must not escape')
    if(state==='hang')return new Promise(()=>{})
  })
  assert.equal((await call('/health')).status,200);assert.equal(probes,0)
  const good=await call('/ready');assert.equal(good.status,200);assert.equal(good.headers.get('cache-control'),'no-store')
  state='bad';const failed=await call('/ready');assert.equal(failed.status,503)
  assert.deepEqual(await failed.json(),{success:false,message:'Service unavailable'})
  state='hang';const now=Date.now();const slow=await call('/ready')
  assert.equal(slow.status,503);assert.ok(Date.now()-now<3500)
  assert.equal((await call('/health')).status,200)
  state='ok';assert.equal((await call('/ready')).status,200)
})

test('production binding and local binding',async t=>{
  const settings=config(stagingEnv())
  for(const prod of [true,false]){
    const server=createApp(settings,memory()).listen(0,bindHost(prod))
    await once(server,'listening')
    assert.equal(server.address().address,prod?'0.0.0.0':'127.0.0.1')
    await new Promise(resolve=>server.close(resolve))
  }
})

test('proxy trust is explicit; untrusted peer and forged left-hand forwarding cannot evade throttling',async t=>{
  const {server}=await launch(t,config(stagingEnv({RENDER_TRUSTED_PROXY_IPS:'127.0.0.2'})))
  const identity={email:'nonexistent@example.test',password:'SyntheticWrongPassword!'}
  const call=(localAddress,forwarded)=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:server.address().port,path:'/api/auth/login',method:'POST',localAddress,
      headers:{Origin:stagingClient,'X-CareSync':'1','Content-Type':'application/json','X-Forwarded-For':forwarded}},
    res=>{res.resume();res.on('end',()=>resolve(res.statusCode))})
    req.on('error',reject);req.end(JSON.stringify(identity))
  })
  for(let i=1;i<=10;i++)assert.equal(await call('127.0.0.1','192.0.2.'+i),401)
  assert.equal(await call('127.0.0.1','198.51.100.9'),429)
  for(let i=1;i<=10;i++)assert.equal(await call('127.0.0.2','192.0.2.'+i+', 198.51.100.7'),401)
  assert.equal(await call('127.0.0.2','203.0.113.8, 198.51.100.7'),429)
  assert.equal(await call('127.0.0.2','203.0.113.8, 198.51.100.8'),401)
})
