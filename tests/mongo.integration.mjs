import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {MongoClient} from 'mongodb'
import {initialize} from '../src/database.ts'
import {register,login,identify,requestReset,reset} from '../src/auth.ts'
import {assign,createClinic,review} from '../src/provision.ts'

test('MongoDB startup, unique indexes, relationships, atomic recovery and expiry',async t=>{
  const uri=process.env.TEST_MONGODB_URI||'mongodb://127.0.0.1:27017'
  const client=new MongoClient(uri,{serverSelectionTimeoutMS:3000,ignoreUndefined:true})

  try{await client.connect()}catch{await client.close();throw Error('Isolated MongoDB unavailable')}
  const db=client.db('caresync_test_'+randomUUID().replaceAll('-',''))
  t.after(async()=>{try{await db.dropDatabase()}finally{await client.close()}})
  const store=await initialize(db)
  const password=randomUUID()+'Aa'
  const input={email:'local@example.org',password,fullName:'Test User'}
  const results=await Promise.allSettled([register(store,input),register(store,{...input,email:input.email.toUpperCase()})])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409)
  assert.ok((await store.sessions.indexes()).some(i=>i.expireAfterSeconds===0))
  const operator=await register(store,{...input,email:'operator@example.org',role:'CLINIC_OPERATOR'})
  const place=await createClinic(store,{name:'Test Clinic',description:''})
  await assert.rejects(assign(store,place._id,{userId:operator.id}))
  await review(store,randomUUID(),operator.id,{accountStatus:'active'})
  await assign(store,place._id,{userId:operator.id})
  await assign(store,place._id,{userId:operator.id})
  assert.equal(await store.operators.countDocuments(),1)
  const {email}=input
  const {raw}=await login(store,{email,password},60000)
  assert.ok(await identify(store,raw))
  let token
  await requestReset(store,{email},{client:'http://localhost',resetMs:60000},async(_,url)=>{token=url.split('=')[1]})
  const change=()=>reset(store,{token,password:password+'B'})
  const attempts=await Promise.allSettled([change(),change()])
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(await identify(store,raw),null)
  const expired=await login(store,{email,password:password+'B'},-1)
  assert.equal(await identify(store,expired.raw),null)
})
