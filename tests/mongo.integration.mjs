import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {MongoClient} from 'mongodb'
import {setTimeout as delay} from 'node:timers/promises'
import {collections,initialize} from '../src/database.ts'
import {digest,register,login,identify,requestReset,reset} from '../src/auth.ts'
import {assign,createClinic,review} from '../src/provision.ts'

test('MongoDB startup, unique indexes, relationships, atomic recovery and expiry',async t=>{
  const uri=process.env.TEST_MONGODB_URI||'mongodb://127.0.0.1:27017'
  const client=new MongoClient(uri,{serverSelectionTimeoutMS:3000,ignoreUndefined:true})

  try{await client.connect()}catch{await client.close();throw Error('Isolated MongoDB unavailable')}
  const db=client.db('caresync_test_'+randomUUID().replaceAll('-',''))
  t.after(async()=>{try{await db.dropDatabase()}finally{await client.close()}})
  const store=await initialize(db)
  const password=randomUUID()+'Aa'
  const {version}=await db.command({buildInfo:1})
  t.diagnostic('MongoDB '+version)
  const bootstrap=email=>{
    const result=spawnSync(process.execPath,['src/bootstrap.ts'],{
      env:{...process.env,...parseEnv(readFileSync('.env.example','utf8')),NODE_ENV:'test',
        MONGODB_URI:uri,MONGODB_DB_NAME:db.databaseName,CARESYNC_BOOTSTRAP:'first-admin'},
      input:JSON.stringify({fullName:'Bootstrap Test',email,password}),timeout:20000})
    return result.status
  }
  assert.equal(bootstrap('admin@example.org'),0)
  assert.equal(bootstrap('another@example.org'),1)
  assert.equal(await store.users.countDocuments({role:'ADMIN'}),1)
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
  const doctor=await register(store,{...input,email:'doctor@example.org',role:'DOCTOR'})
  await review(store,randomUUID(),doctor.id,{accountStatus:'active'})
  assert.equal(await store.doctors.countDocuments({userId:doctor.id}),1)
  const {email}=input
  const {raw}=await login(store,{email,password},60000)
  assert.ok(await identify(store,raw))
  const reader=new MongoClient(uri,{serverSelectionTimeoutMS:3000})
  try{
    await reader.connect()
    const persisted=await identify(collections(reader.db(db.databaseName)),raw)
    assert.equal(persisted?.normalizedEmail,email)
    t.diagnostic('Session and user visible from an independent connection')
  }finally{await reader.close()}
  let token
  await requestReset(store,{email},{client:'http://localhost',resetMs:60000},async(_,url)=>{token=url.split('=')[1]})
  const grant=await store.users.findOne({normalizedEmail:email})
  assert.ok(grant.resetHash===digest(token))
  assert.ok(grant.resetExpires>new Date())
  const change=()=>reset(store,{token,password:password+'B'})
  const attempts=await Promise.allSettled([change(),change()])
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(await identify(store,raw),null)
  const consumed=await store.users.findOne({normalizedEmail:email})
  assert.ok(!('resetHash' in consumed) && !('resetExpires' in consumed))
  const expired=await login(store,{email,password:password+'B'},60000)
  const sessionKey={_id:digest(expired.raw)}
  assert.equal((await store.sessions.updateOne(sessionKey,{$set:{expiresAt:new Date(0)}})).matchedCount,1)
  assert.equal(await identify(store,expired.raw),null)
  const deadline=Date.now()+120000
  while(await store.sessions.findOne(sessionKey)){
    assert.ok(Date.now()<deadline,'Expired session remained after two minutes')
    await delay(1000)
  }
  t.diagnostic('MongoDB physically removed the expired session')
  const expected={
    users:[[{normalizedEmail:1},{unique:true}],[{accountStatus:1}],[{role:1,accountStatus:1}],
      [{resetHash:1},{unique:true,sparse:true}],[{resetExpires:1}],
      [{bootstrapAdmin:1},{unique:true,partialFilterExpression:{bootstrapAdmin:true}}]],
    doctorProfiles:[[{userId:1},{unique:true}]],clinics:[],
    clinicOperators:[[{userId:1,clinicId:1},{unique:true}],[{clinicId:1}]],
    sessions:[[{userId:1}],[{expiresAt:1},{expireAfterSeconds:0}]]
  }
  const names=(await db.listCollections().toArray()).map(c=>c.name)
  for(const [name,specs] of Object.entries(expected)){
    assert.ok(names.includes(name),name)
    const indexes=await db.collection(name).indexes()
    for(const [key,options] of [[{_id:1}],...specs]){
      const index=indexes.find(i=>JSON.stringify(i.key)===JSON.stringify(key))
      assert.ok(index,name+' missing '+JSON.stringify(key))
      for(const [k,v] of Object.entries(options||{}))assert.deepEqual(index[k],v)
    }
    t.diagnostic(name+' verified '+indexes.map(i=>i.name).join(', '))
  }
})
