import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {register,login,identify,Problem} from '../src/auth.ts'
import {googleLink} from '../src/providers.ts'
import {config} from '../src/config.ts'
import {stagingEnv} from './staging-fixture.mjs'
import {memory} from './store.mjs'

const provider=(email,sub='google-subject')=>async url=>{
  if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'synthetic-access-token'})
  return Response.json({sub,email,email_verified:true,name:'Synthetic Google User'})
}
const account=()=>({email:randomUUID()+'@example.test',fullName:'Synthetic User',password:randomUUID()+'Aa'})

test('Google linking requires the same verified email and preserves the active session',async()=>{
  const settings=config(stagingEnv({CARESYNC_STAGING_GOOGLE_ENABLED:'true',
    GOOGLE_CLIENT_ID:'synthetic-client-id',GOOGLE_CLIENT_SECRET:'synthetic-client-secret'}))
  const store=memory(),credentials=account()
  const created=await register(store,credentials)
  const session=await login(store,{email:credentials.email,password:credentials.password},settings.sessionMs,settings.jwtKey)
  const linked=await googleLink(store,settings,'synthetic-code',created.id,provider(credentials.email))
  assert.equal(linked.linked,true)
  const current=await identify(store,session.raw,settings.jwtKey)
  assert.equal(current?.googleSubject,'google-subject')
  assert.equal(current?.emailVerified,true)
  assert.equal(current?.version,0)
})

test('Google linking rejects a different Google email',async()=>{
  const settings=config(stagingEnv({CARESYNC_STAGING_GOOGLE_ENABLED:'true',
    GOOGLE_CLIENT_ID:'synthetic-client-id',GOOGLE_CLIENT_SECRET:'synthetic-client-secret'}))
  const store=memory(),credentials=account()
  const created=await register(store,credentials)
  await assert.rejects(googleLink(store,settings,'synthetic-code',created.id,
    provider('different@example.test')),e=>e instanceof Problem&&e.status===403)
})

test('Google subject cannot be linked to two CareSync accounts',async()=>{
  const settings=config(stagingEnv({CARESYNC_STAGING_GOOGLE_ENABLED:'true',
    GOOGLE_CLIENT_ID:'synthetic-client-id',GOOGLE_CLIENT_SECRET:'synthetic-client-secret'}))
  const store=memory(),first=account(),second=account()
  const a=await register(store,first),b=await register(store,second)
  await store.users.updateOne({_id:b.id},{$set:{googleSubject:'google-subject'}})
  await assert.rejects(googleLink(store,settings,'synthetic-code',a.id,provider(first.email)),
    e=>e instanceof Problem&&e.status===409)
})
