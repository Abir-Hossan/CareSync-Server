import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {pilot} from './pilot.mjs'

test('replica set scheduling, allocation, privacy and cancellation',async t=>{
  const {doctor,patient,account,specialist,time,store,call,clinicId}=await pilot(t)
  const other=await account('PATIENT'),second=await specialist()
  const profileId=doctor.profileId,path='specialists/'+profileId
  const add=(i,clinic=clinicId)=>call(doctor,'availability','POST',{clinicId:clinic,at:time(i)})
  const offers=async()=>(await call(null,path)).data.offers
  const intent=o=>({profileId,slotId:o.slotId,terms:o.terms,requestId:randomUUID()})
  const book=(a,data)=>call(a,'appointments','POST',data)
  const cancel=(a,id)=>call(a,'appointments/'+id,'PATCH',{state:'cancelled'})
  const remove=(a,id)=>call(a,'availability/'+id,'PATCH',{action:'remove'})
  const check=(r,status)=>{assert.equal(r.status,status,r.message);return r.data}
  for(const a of [null,await account('ADMIN'),await account('CLINIC_OPERATOR')]){
    check(await call(a,'appointments'),a?403:401)
    check(await call(a,'availability'),a?403:401)
    check(await book(a,{}),a?403:401)
  }
  check(await call(patient,'availability'),403)
  check(await book(doctor,{}),403)
  check(await add(-500),400)
  check(await add(0.5),400)
  check(await add(1,randomUUID()),409)
  assert.deepEqual((await Promise.all([add(0),add(0)])).map(x=>x.status).sort(),[201,409])
  for(let i=1;i<=6;i++)check(await add(i),201)
  const slots=await offers()
  assert.equal(slots.length,7)
  assert.ok(!JSON.stringify(slots).includes(clinicId))
  const input=intent(slots[0])
  check(await remove(second,input.slotId),409)
  check(await remove(doctor,slots[6].slotId),200)
  check(await book(patient,intent(slots[6])),409)
  check(await book(patient,{...input,patientUserId:other.id}),400)
  check(await book(patient,{...input,profileId:randomUUID()}),404)
  const update=fields=>store.doctors.updateOne({_id:profileId},{$set:fields})
  await update({published:false})
  check(await book(patient,input),404)
  await update({published:true,'listing.feeCents':500})
  check(await book(patient,input),409)
  await update({'listing.feeCents':1250})
  await store.clinics.updateOne({_id:clinicId},{$set:{status:'suspended'}})
  assert.equal((await offers()).length,0)
  check(await book(patient,input),409)
  await store.clinics.updateOne({_id:clinicId},{$set:{status:'active'}})
  const original=store.events.insertMany
  try{
    store.events.insertMany=async()=>{throw Error('controlled audit failure')}
    check(await book(patient,input),503)
  }finally{store.events.insertMany=original}
  assert.equal(await store.appointments.countDocuments(),0)
  assert.equal((await offers()).length,6)
  const contenders=[patient,other]
  for(let j=2;j<20;j++)contenders.push(await account('PATIENT'))
  const results=await Promise.all(contenders.map(a=>book(a,input)))
  assert.equal(results.filter(r=>r.status===201).length,1)
  assert.equal(results.filter(r=>r.status===409).length,19)
  const i=results.findIndex(r=>r.status===201),winner=contenders[i],loser=contenders[(i+1)%contenders.length]
  const receipt=results[i].data
  assert.equal(receipt.feeCents,1250)
  assert.equal(Date.parse(receipt.endAt)-Date.parse(receipt.startAt),1800000)
  assert.deepEqual(check(await book(winner,input),200),receipt)
  check(await book(winner,{...intent(slots[1]),requestId:input.requestId}),409)
  check(await remove(doctor,input.slotId),409)
  check(await add(0),409)
  assert.equal((await call(loser,'appointments')).data.items.length,0)
  assert.equal((await call(second,'appointments')).data.items.length,0)
  const schedule=check(await call(doctor,'appointments?date='+time(0).slice(0,10)),200)
  assert.equal(schedule.items[0].patientName,'Fixture PATIENT')
  assert.doesNotMatch(JSON.stringify(schedule),/email|patientUserId|feeCents|requestId|terms|password/i)
  check(await call(doctor,'appointments?patientId='+winner.id),400)
  check(await cancel(loser,receipt.reference),404)
  const batch=await Promise.all(slots.slice(1,5).map(s=>book(winner,intent(s))))
  assert.deepEqual(batch.map(r=>r.status).sort(),[201,201,409,409])
  check(await cancel(winner,receipt.reference),200)
  check(await cancel(winner,receipt.reference),409)
  assert.equal((await call(winner,'appointments?view=cancelled')).data.items.length,1)
  assert.equal(await store.events.countDocuments({appointmentId:receipt.reference}),3)
  check(await add(0),201)
  check(await book(winner,intent((await offers())[0])),201)
  assert.equal((await call(winner,'appointments')).data.items.length,3)
  const pastId=randomUUID()
  const model=await store.appointments.findOne({patientUserId:winner.id,state:'confirmed'})
  await store.appointments.insertOne({...model,_id:pastId,slotId:randomUUID(),requestId:randomUUID(),
    startAt:new Date(0),endAt:new Date(1800000)})
  check(await cancel(winner,pastId),409)
  assert.equal((await call(winner,'appointments?view=past')).data.items.length,1)
  await store.users.updateOne({_id:doctor.id},{$set:{accountStatus:'suspended'}})
  check(await call(null,path),404)
  check(await call(doctor,'availability'),401)
})
