import {test} from 'node:test'
import assert from 'node:assert/strict'
import {zone} from '../src/models.ts'
import {appointment,intent,pageQuery} from '../src/appointments.ts'
import {duration,validTime,slotInput} from '../src/availability.ts'
import {randomUUID} from 'node:crypto'
test('future UTC half hours only, no duration override',()=>{
  const n=Math.ceil(Date.now()/duration)*duration+duration
  assert.equal(duration,1800000)
  for(const v of [n+1,0,n+181*86400000])assert.equal(validTime(new Date(v)),false)
  assert.ok(validTime(new Date(n)))
  const input={clinicId:randomUUID(),at:new Date(n).toISOString()}
  assert.ok(slotInput.safeParse(input).success)
  assert.ok(!slotInput.safeParse({...input,endAt:input.at}).success)
})
test('strict ownership and state inputs',()=>{
  const request={profileId:randomUUID(),slotId:randomUUID(),requestId:randomUUID(),terms:'a'.repeat(64)}
  for(const extra of [{patientId:randomUUID()},{feeCents:1},{requestId:'bad'}])
    assert.ok(!intent.safeParse({...request,...extra}).success)
  for(const q of [{page:'0'},{date:'2026-02-30'},{doctorId:randomUUID()}])assert.ok(!pageQuery.safeParse(q).success)
  assert.ok(!appointment.shape.durationMinutes.safeParse(60).success)
  assert.ok(!appointment.shape.state.safeParse('paid').success)
})
test('IANA validation and clinic day boundary',()=>{
  assert.ok(!zone.safeParse('Fake/Zone').success)
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone.parse('America/New_York'),day:'2-digit'})
  assert.equal(fmt.format(new Date('2030-01-01T02:00:00Z')),'31')
})

import {publishReviewed} from '../src/publication.ts'
import {onboarding} from '../src/onboarding.ts'

test('publication requires reviewed, current credentials, valid clinics and free inventory',async()=>{
  const actor=randomUUID(),clinicId=randomUUID(),now=new Date(),session={}
  const account={_id:randomUUID(),role:'DOCTOR',accountStatus:'active',version:1,evidence:{document:'synthetic-fixture',submittedAt:now},
    decisions:[{actor,at:now,decision:'active',version:0,evidenceAt:now}]}
  const profile={_id:randomUUID(),userId:account._id,professionalName:'Synthetic Doctor',verificationStatus:'verified',
    biography:'Test only',specialization:'Cardiology',listing:{conditions:[],qualifications:['Test'],years:2},createdAt:now,updatedAt:now}
  const clinic={_id:clinicId,name:'Test clinic',address:'Test street',timeZone:'Asia/Dhaka'}
  const history=[]
  let upcoming=null
  const lock=async()=>({matchedCount:1})
  const store={
    doctors:{findOne:q=>!q.updatedAt||+q.updatedAt===+profile.updatedAt?profile:null,
      updateOne:async(q,op,opts)=>{assert.equal(opts.session,session);Object.assign(profile,op.$set);return {modifiedCount:1}}},
    users:{findOne:()=>account,updateOne:lock},
    clinics:{updateOne:lock,find:q=>({limit(){return this},toArray:()=>q._id.$in.includes(clinicId)?[clinic]:[]})},
    appointments:{findOne:()=>upcoming},
    publications:{insertOne:(row,opts)=>{assert.equal(opts.session,session);history.push(row)}}
  }
  const input={profileId:profile._id,expectedUpdatedAt:now.toISOString(),department:'Cardiology',feeCents:2500,clinicIds:[clinicId],reviewed:true}
  const publish=(change={})=>publishReviewed(store,{...input,...change},{actor,session})
  assert.equal((await onboarding(store,account)).eligible,false)
  await assert.rejects(publish({reviewed:false}))
  await assert.rejects(publish({clinicIds:[randomUUID()]}),{status:400})
  account.decisions[0].evidenceAt=new Date(0)
  await assert.rejects(publish(),{status:409})
  account.decisions[0].evidenceAt=now
  upcoming={}
  await assert.rejects(publish(),{status:409})
  upcoming=null
  assert.equal(history.length,0)
  await publish()
  assert.equal((await onboarding(store,account)).eligible,true)
  await assert.rejects(publish(),{status:409})
  assert.equal(history.length,1)
  assert.equal(history[0].actor,actor)
  assert.equal(history[0].profileId,profile._id)
})
