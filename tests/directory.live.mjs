import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {fixture} from './live.mjs'
import {createApp} from '../src/app.ts'
import {config} from '../src/config.ts'
import {listing} from '../src/models.ts'

test('real MongoDB public directory, isolation and withdrawal',async t=>{
  const {store}=await fixture(t)
  const settings=config({...parseEnv(readFileSync('.env.example','utf8')),LOG_LEVEL:'error'})
  const server=createApp(settings,store).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const get=async(path='',status=200)=>{
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/specialists'+path)
    assert.equal(res.status,status,path)
    assert.equal(res.headers.get('cache-control'),'no-store')
    return (await res.json()).data
  }
  assert.equal((await get()).publishedTotal,0)
  const clinicId=randomUUID(),closed=randomUUID()
  await store.clinics.insertMany([{_id:clinicId,name:'Test Clinic',city:'London',status:'active'},
    {_id:closed,name:'PRIVATE',status:'suspended'}])
  const userId=randomUUID(),profile=randomUUID()
  const slot=new Date('2099-03-04T10:00:00Z')
  const data=listing.parse({clinicIds:[clinicId,closed],modes:['online','in-person'],conditions:['Migraine'],
    department:'Neurology',slots:[{at:new Date(0),mode:'online'},{at:slot,mode:'online'}],
    feeCents:1299,reviews:[{text:'Test',score:4,date:'2026-01-01',published:true},
      {text:'PRIVATE',score:1,date:'2026-01-01',published:false}]})
  await store.users.insertOne({_id:userId,role:'DOCTOR',accountStatus:'active',normalizedEmail:'PRIVATE'})
  await store.doctors.insertOne({_id:profile,userId,professionalName:'Test Doctor',verificationStatus:'verified',listing:data})
  await get('/'+profile,404)
  await store.doctors.updateOne({_id:profile},{$set:{published:true}})
  const page=await get('?q=migr&mode=online&location=lond&min=12.99&max=13&date=2099-03-04&department=Neurology')
  assert.equal(page.total,1)
  assert.equal(page.publishedTotal,1)
  const noMatch=await get('?mode=in-person&q=nonexistent');assert.equal(noMatch.total,0);assert.equal(noMatch.publishedTotal,1);assert.deepEqual(noMatch.departments,['Neurology'])
  assert.equal(page.items[0].reviewCount,1)
  assert.equal(page.items[0].rating,4)
  assert.equal(page.items[0].slots.length,1)
  assert.equal(page.items[0].reviews,undefined)
  assert.equal((await get('?mode=in-person')).items[0].slots.length,0)
  const detail=await get('/'+profile)
  assert.equal(detail.reviews[0].text,'Test')
  assert.equal(detail.clinics.length,1)
  assert.doesNotMatch(JSON.stringify([page,detail]),/PRIVATE|userId|normalizedEmail|clinicIds/)
  for(const q of ['max=12','q=.*','date=2099-03-04&mode=in-person','location=PRIVATE'])
    assert.equal((await get('?'+q)).total,0)
  for(const q of ['?page=2&page=1','?q[$gt]=x','/bad','/'+profile+'?foo=1'])await get(q,400)
  for(const change of [{accountStatus:'suspended'},{accountStatus:'pending'},{accountStatus:'active',role:'PATIENT'}]){
    await store.users.updateOne({_id:userId},{$set:change})
    await get('/'+profile,404)
    assert.equal((await get()).total,0)
  }
  await store.users.updateOne({_id:userId},{$set:{role:'DOCTOR'}})
  await store.doctors.updateOne({_id:profile},{$set:{verificationStatus:'pending'}})
  await get('/'+profile,404)
  for(let i=0;i<7;i++){
    const uid=randomUUID()
    await store.users.insertOne({_id:uid,role:'DOCTOR',accountStatus:'active',normalizedEmail:uid})
    await store.doctors.insertOne({_id:randomUUID(),userId:uid,published:true,professionalName:'Test '+i,verificationStatus:'verified'})
  }
  assert.equal((await get()).items.length,6)
  assert.equal((await get('?page=2')).items[0].professionalName,'Test 6')
})
