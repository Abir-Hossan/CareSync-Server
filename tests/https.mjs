import assert from 'node:assert/strict'
import {createServer,request} from 'node:https'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {parseEnv} from 'node:util'
import {readFileSync} from 'node:fs'
import {createApp} from '../src/app.ts'
import {config} from '../src/config.ts'
import {memory} from './store.mjs'

const {cert,key}=JSON.parse(readFileSync(0,'utf8'))
const origin='https://ui.example'
const settings=config({...parseEnv(readFileSync(new URL('../.env.example',import.meta.url),'utf8')),
  NODE_ENV:'production',DEPLOYMENT_ENV:'production',PASSWORD_RECOVERY_MODE:'enabled',CLIENT_URL:origin,ALLOWED_ORIGINS:origin,LOG_LEVEL:'error',
  JWT_SECRET:randomUUID()+randomUUID(),RESET_WEBHOOK_URL:'https://fixture-mail.abirhossan.com/reset',RESET_WEBHOOK_KEY:randomUUID()})
const server=createServer({cert,key},createApp(settings,memory(),async()=>{}))
server.listen(0,'127.0.0.1')
await once(server,'listening')
function call(path,body,cookie=''){
  return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:server.address().port,ca:cert,
      path:'/api/auth/'+path,method:body?'POST':'GET',
      headers:{origin,cookie,'X-CareSync':'1','Content-Type':'application/json'}},res=>{
      const trusted=res.socket.authorized
      res.resume()
      res.on('end',()=>trusted?resolve(res):reject(Error('Untrusted certificate')))
    })
    req.on('error',reject)
    req.end(JSON.stringify(body))
  })
}
try{
  const credentials={email:'local@example.org',password:randomUUID()+'Aa'}
  assert.equal((await call('register',{...credentials,fullName:'TLS Test'})).statusCode,201)
  const login=await call('login',credentials)
  assert.equal(login.statusCode,200)
  assert.ok(login.headers['strict-transport-security'])
  const header=login.headers['set-cookie'][0]
  for(const flag of ['__Host-caresync=','HttpOnly','Secure','SameSite=Lax','Path=/'])
    assert.ok(header.includes(flag))
  assert.ok(!header.toLowerCase().includes('domain='))
  const cookie=header.split(';')[0]
  assert.equal((await call('me',undefined,cookie)).statusCode,200)
  const out=await call('logout',{},cookie)
  assert.equal(out.statusCode,200)
  assert.ok(out.headers['set-cookie'][0].includes('Expires=Thu, 01 Jan 1970'))
  assert.equal((await call('me',undefined,cookie)).statusCode,401)
  console.log('PASS: trusted loopback TLS, HSTS, production cookie flags, session and logout replay')
}finally{server.close()}

