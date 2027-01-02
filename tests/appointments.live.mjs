import {initiate,history,outcome,reconcile} from '../src/payments.ts'
import {revenue} from '../src/analytics.ts'
import {googleLogin,hostAvatar} from '../src/providers.ts'
import {identify} from '../src/auth.ts'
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
  const settings={googleId:'test',googleSecret:'test',origin:'https://example.invalid',jwtKey:randomUUID()+randomUUID(),sessionMs:60000}
  const provider=async url=>Response.json(url.includes('token')?{access_token:'fixture'}:
    {sub:'test-provider',email:'fixture@example.org',email_verified:true,name:'Fixture Patient'})
  const session=await googleLogin(store,settings,'fixture',provider)
  assert.equal((await identify(store,session,settings.jwtKey)).role,'PATIENT')
  await googleLogin(store,settings,'fixture',provider)
  assert.equal(await store.users.countDocuments({googleSubject:'test-provider'}),1)
  await assert.rejects(googleLogin(store,settings,'fixture',async url=>Response.json(url.includes('token')?{access_token:'fixture'}:
    {sub:'other',email:'fixture@example.org',email_verified:true,name:'Other Patient'})))
  await assert.rejects(hostAvatar('test','test',async()=>Response.json({success:false})))
  assert.equal(await hostAvatar('test','test',async()=>Response.json({success:true,data:{url:'https://i.ibb.co/test.png'}})),'https://i.ibb.co/test.png')
  const current=randomUUID()
  const now=Date.now()
  await store.appointments.insertOne({...model,_id:current,slotId:randomUUID(),requestId:randomUUID(),
    startAt:new Date(now-60000),endAt:new Date(now+1740000)})
  const operator=await account('CLINIC_OPERATOR'),admin=await account('ADMIN')
  check(await call(patient,'analytics/operator'),403)
  assert.equal(check(await call(operator,'analytics/operator'),200).monthly.length,0)
  check(await call(admin,'admin/clinics/'+clinicId+'/operators','POST',{userId:operator.id}),200)
  for(const actor of [doctor,operator]){
    const summary=check(await call(actor,'analytics/operator'),200)
    assert.equal(summary.revenueCents,0)
    assert.ok(summary.monthly.some(row=>row.appointments>0&&row.scheduledCents>0))
  }
  const hold=randomUUID()
  await store.appointments.insertOne({...model,_id:hold,state:'pending',payment:'online',requestId:randomUUID(),slotId:randomUUID(),
    startAt:new Date(Date.now()+30*86400000),endAt:new Date(Date.now()+30*86400000+1800000)})
  const oldFetch=globalThis.fetch
  const {payments}=await import('../src/payments.ts')
  const {default:express}=await import('express')
  const sandbox={merchant:'fixture',merchantKey:'fixture',sslBase:'https://sandbox.sslcommerz.com',origin:'https://example.invalid',client:'https://example.invalid'}
  const api=express().use('/api/payments',payments(store,sandbox)).listen(0,'127.0.0.1')
  await new Promise(resolve=>api.once('listening',resolve))
  let transaction,phase='FAILED',attempts=0
  try{
    globalThis.fetch=async(url,opts)=>{
      if(String(url).startsWith('http://127.0.0.1:'))return oldFetch(url,opts)
      assert.ok(url.startsWith('https://sandbox.sslcommerz.com/'))
      if(opts.body){
        attempts++
        transaction=opts.body.get('tran_id')
        return Response.json({status:'SUCCESS',sessionkey:'synthetic',GatewayPageURL:'https://sandbox.sslcommerz.com/test'})
      }
      return Response.json({tran_id:phase==="wrong"?"wrong":transaction,value_a:phase==="mismatch"?"wrong":hold,status:phase,currency_type:'USD',currency_amount:(model.feeCents/100).toFixed(2),risk_level:'0'})
    }
    const start=()=>initiate(store,sandbox,hold,winner.id,'01000000000')
    const callback=()=>oldFetch('http://127.0.0.1:'+api.address().port+'/api/payments/callback/success',
      {method:'POST',body:new URLSearchParams({tran_id:transaction}),redirect:'manual'})
    for(const step of ['FAILED','CANCELLED','VALID']){
      phase=step
      await start()
      await start()
      if(phase==='VALID'){
        for(const bad of ['wrong','mismatch']){
          phase=bad
          await assert.rejects(reconcile(store,sandbox,transaction))
        }
        await assert.rejects(reconcile(store,sandbox,'bad'))
        await assert.rejects(reconcile(store,sandbox,transaction,loser.id))
        phase='PENDING'
        assert.equal(await reconcile(store,sandbox,transaction,winner.id),'pending')
        assert.equal((await store.appointments.findOne({_id:hold})).state,'pending')
        assert.equal((await revenue(store,{})).length,0)
        phase='VALID'
        const replies=await Promise.all([callback(),callback(),callback()])
        assert.ok(replies.every(r=>r.status===303))
      }
      assert.equal((await callback()).status,303)
      assert.equal((await callback()).status,303)
    }
    assert.equal(await store.events.countDocuments({appointmentId:hold,type:'confirmed'}),1)
    assert.equal((await store.appointments.findOne({_id:hold})).state,'confirmed')
    assert.equal(attempts,3)
    await assert.rejects(start())
    assert.equal((await history(store,winner.id)).length,3)
    assert.equal((await history(store,loser.id)).length,0)
    assert.equal((await revenue(store,{doctorUserId:doctor.id}))[0].cents,model.feeCents)
    assert.equal((await revenue(store,{doctorUserId:randomUUID()})).length,0)
    assert.equal(outcome({status:'VALID',currency_amount:'1.00',currency_type:'USD',tran_id:transaction,risk_level:'0'},transaction,1250),'pending')
  }finally{globalThis.fetch=oldFetch;api.close()}
  assert.ok(check(await call(admin,'admin/overview'),200).activeAppointments>0)
  check(await call(operator,'admin/overview'),403)
  check(await call(null,'contact','POST',{name:'Test User',email:'synthetic@example.org',subject:'Booking',message:'Test support message'}),201)
  assert.equal(check(await call(admin,'admin/inquiries'),200).length,1)
  check(await call(patient,'admin/inquiries'),403)
  check(await call(winner,'auth/me','PATCH',{fullName:'Test User',bio:'Fixture',phone:'123456789'}),200)
  assert.equal(check(await call(winner,'auth/profile'),200).bio,'Fixture')
  assert.equal(check(await call(winner,'auth/me'),200).phone,undefined)
  const endpoint='consultations/'+current,notes='appointments/'+current+'/notes'
  check(await call(winner,'consultations'),403)
  assert.ok(check(await call(doctor,'consultations'),200).some(v=>v.reference===current))
  const complete={stage:'completed',notes:'Synthetic test',prescription:''}
  check(await call(doctor,endpoint,'PATCH',complete),409)
  check(await call(doctor,endpoint,'PATCH',{stage:'in-progress'}),200)
  check(await call(doctor,endpoint,'PATCH',complete),200)
  check(await call(doctor,endpoint,'PATCH',complete),404)
  check(await call(loser,notes),404)
  assert.equal(check(await call(winner,notes),200).notes,complete.notes)
  assert.equal((await call(winner,'appointments?view=past')).data.items.some(a=>a.clinical),false)
  await store.users.updateOne({_id:doctor.id},{$set:{accountStatus:'suspended'}})
  check(await call(null,path),404)
  check(await call(doctor,'availability'),401)
})






test('online checkout holds a slot without confirming or releasing it to another patient',async t=>{
  const {doctor,patient,store,call,clinicId,time,account}=await pilot(t)
  const {book}=await import('../src/appointments.ts')
  const {status}=await call(doctor,'availability','POST',{clinicId,at:time(2)})
  assert.equal(status,201)
  const path='specialists/'+doctor.profileId
  const offer=(await call(null,path)).data.offers[0]
  const input={profileId:doctor.profileId,slotId:offer.slotId,terms:offer.terms,requestId:randomUUID()}
  const actor=await store.users.findOne({_id:patient.id})
  const held=await book(store,actor,input,true)
  assert.equal(held.data.state,'pending')
  assert.equal((await book(store,actor,input,true)).created,false)
  assert.equal(await store.events.countDocuments({appointmentId:held.data.reference,type:'confirmed'}),0)
  assert.equal((await call(await account('PATIENT'),'appointments','POST',input)).status,409)
  assert.equal((await call(patient,'appointments/'+held.data.reference,'PATCH',{state:'cancelled'})).status,200)
})


test('expired hold, missing provider session and late settlement',async t=>{
  const {doctor,patient,store,call,clinicId,time,account,apiOrigin}=await pilot(t,0,true)
  const {book}=await import('../src/appointments.ts')
  const {releaseExpired}=await import('../src/payments.ts')
  const path='specialists/'+doctor.profileId
  const actor=await store.users.findOne({_id:patient.id})
  const offers=async()=> (await call(null,path)).data.offers
  const intent=o=>({profileId:doctor.profileId,slotId:o.slotId,terms:o.terms,requestId:randomUUID()})
  for(const taken of [false,true]){
    await call(doctor,'availability','POST',{clinicId,at:time(taken?6:3)})
    const held=await book(store,actor,intent((await offers())[0]),true)
    const ref=held.data.reference
    const row=await store.appointments.findOne({_id:ref})
    assert.equal(+row.expiresAt-+row.createdAt,600000)
    const liveFetch=globalThis.fetch
    let id,attempts=0
    try{
      globalThis.fetch=async(_,opts)=>{attempts++;id=opts.body.get('tran_id');throw Error('simulated response loss')}
      const begin=()=>initiate(store,{merchant:'fixture',merchantKey:'fixture',origin:'https://example.invalid'},ref,patient.id,'01000000000')
      await assert.rejects(begin())
      await assert.rejects(begin())
      assert.equal(attempts,1)
      assert.equal((await store.appointments.findOne({_id:ref})).charge.id,id)
    }finally{globalThis.fetch=liveFetch}
    await releaseExpired(store,new Date(+row.expiresAt-1))
    assert.equal((await offers()).length,0)
    await releaseExpired(store,row.expiresAt)
    await releaseExpired(store,row.expiresAt)
    assert.equal((await offers()).length,1)
    if(taken){
      const other=await account('PATIENT')
      const competitor=await store.users.findOne({_id:other.id})
      const booking=await book(store,competitor,intent((await offers())[0]),false)
      assert.equal((await store.appointments.findOne({_id:booking.data.reference})).state,'confirmed')
    }
    const original=globalThis.fetch
    try{
      globalThis.fetch=async url=>{
        assert.equal(new URL(url).searchParams.get('tran_id'),id)
        return Response.json({element:[{tran_id:id,value_a:ref,status:'VALID',risk_level:'0',currency_type:'USD',currency_amount:'12.50'}]})
      }
      const callback=result=>original(apiOrigin+'/api/payments/callback/'+result,{
        method:'POST',redirect:'manual',body:new URLSearchParams({tran_id:id})})
      const validFetch=globalThis.fetch
      globalThis.fetch=async()=>Response.json({element:[]})
      assert.equal((await callback('success')).status,303)
      assert.equal((await store.appointments.findOne({_id:ref})).charge.status,'pending')
      globalThis.fetch=validFetch
      const responses=await Promise.all([callback('success'),callback('success'),callback('cancel')])
      assert.deepEqual(responses.map(r=>r.status),[303,303,303])
      const settle=()=>reconcile(store,{merchant:'test',merchantKey:'test'},id)
      const expected=taken?'refund_requested':'paid'
      assert.deepEqual(await Promise.all([settle(),settle()]),[expected,expected])
      const result=await store.appointments.findOne({_id:ref})
      assert.equal(result.state,taken?'cancelled':'confirmed')
      assert.equal(!!result.charge.refundRequestedAt,taken)
      // Check that already processed callbacks cannot trigger a second refund request.
      const replay=await Promise.all([callback('success'),callback('cancel'),callback('fail')])
      assert.deepEqual(replay.map(r=>r.status),[303,303,303])
      const afterReplay=await store.appointments.findOne({_id:ref})
      assert.equal(afterReplay.state,result.state)
      assert.equal(afterReplay.charge.status,expected)
      assert.deepEqual(afterReplay.charge.paidAt,result.charge.paidAt)
      assert.deepEqual(afterReplay.charge.refundRequestedAt,result.charge.refundRequestedAt)
      assert.equal(await store.appointments.countDocuments({startAt:row.startAt,state:'confirmed'}),1)
    }finally{globalThis.fetch=original}
  }
})



