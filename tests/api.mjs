import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {config} from '../src/config.ts'
import {createApp} from '../src/app.ts'
const env=parseEnv(readFileSync('.env.example','utf8'))
const server=createApp(config(env)).listen(0,'127.0.0.1')
await once(server,'listening')
after(()=>server.close())
const call=(path='/api/health',opts)=>fetch('http://127.0.0.1:'+server.address().port+path,opts)
test('liveness and browser headers',async()=>{
  const res=await call(undefined,{headers:{origin:env.CLIENT_URL}})
  assert.equal(res.status,200)
  assert.equal(res.headers.get('access-control-allow-origin'),env.CLIENT_URL)
  assert.equal(res.headers.get('access-control-allow-credentials'),'true')
  assert.equal(res.headers.get('x-content-type-options'),'nosniff')
  const data=await res.json()
  assert.deepEqual(data,{success:true,message:'CareSync API is running',timestamp:new Date(data.timestamp).toISOString()})
  assert.ok(Math.abs(Date.now()-Date.parse(data.timestamp))<5000)
})
test('preflight and rejection',async()=>{
  for(const method of ['OPTIONS','GET']){
    const headers={origin:'https://denied.example','access-control-request-method':'GET'}
    const denied=await call(undefined,{method,headers})
    assert.equal(denied.status,403)
    assert.equal(denied.headers.get('access-control-allow-origin'),null)
    headers.origin=env.CLIENT_URL
    const res=await call(undefined,{method,headers})
    assert.equal(res.status,method==='OPTIONS'?204:200)
    assert.equal(res.headers.get('access-control-allow-origin'),env.CLIENT_URL)
  }
})
test('unknown route and parser errors',async()=>{
  assert.equal((await call('/unknown')).status,404)
  for(const [body,status] of [['{',400],['x'.repeat(70000),413]]){
    const res=await call('/',{method:'POST',headers:{'content-type':'application/json'},body})
    assert.equal(res.status,status)
    assert.deepEqual(await res.json(),{success:false,message:'Invalid request'})
  }
})
test('invalid environment',()=>{
  for(const changes of [{PORT:''},{ALLOWED_ORIGINS:'*'},{NODE_ENV:'production'},{MONGODB_URI:'invalid'}])
    assert.throws(()=>config({...env,...changes}))
})

test('capabilities reveal only availability, not provider configuration',async()=>{
  const response=await call('/api/capabilities');assert.equal(response.status,200);assert.deepEqual((await response.json()).data,{google:false,recovery:false,assistant:false,payments:false})
  const reset=await call('/api/auth/forgot-password',{method:'POST',headers:{origin:env.CLIENT_URL,'x-caresync':'1','content-type':'application/json'},body:JSON.stringify({email:'synthetic@example.test'})})
  assert.equal(reset.status,503)
  assert.equal((await reset.json()).message,'Password recovery delivery is unavailable')
})
