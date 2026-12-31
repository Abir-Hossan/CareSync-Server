import test from 'node:test'
import assert from 'node:assert/strict'
import {operatorSummary,adminSummary} from '../src/analytics.ts'
function aggregate(result,verify){
  return {aggregate(p){if(p[0].$match["charge.status"])return {toArray:async()=>[]};verify(p);return {toArray:async()=>result}}}
}
test('doctor scope, approved ratings and no assumed revenue',async()=>{
  const result=await operatorSummary({
    appointments:aggregate([],(p)=>{
      assert.deepEqual(p[0].$match,{state:'confirmed',doctorUserId:'d'})
      assert.equal(p[1].$group.scheduledCents.$sum,'$feeCents')
      assert.equal(p.at(-1).$limit,12)
    }),
    clinics:{find:()=>({sort(){return this},limit(){return this},toArray:async()=>[]})},
    doctors:{findOne:async()=>({published:true,verificationStatus:'verified',listing:{clinicIds:[]}}),...aggregate([{average:4}],p=>{
      assert.equal(p[0].$match.userId,'d')
      assert.equal(p[2].$match['listing.reviews.published'],true)
    })}
  },{_id:'d',role:'DOCTOR'})
  assert.equal(result.averageRating,4)
  assert.equal(result.revenueCents,0)
})
for(const active of [[],['c']])test('clinic scope '+active.length,async()=>{
  const result=await operatorSummary({
    operators:{distinct:async(k,q)=>{assert.equal(q.userId,'o');return ['c','inactive']}},
    clinics:{find:()=>({sort(){return this},limit(){return this},toArray:async()=>[]}),distinct:async(k,q)=>{assert.deepEqual(q,{_id:{$in:['c','inactive']},status:'active'});return active}},
    appointments:aggregate([],p=>assert.deepEqual(p[0].$match,{state:'confirmed',clinicId:{$in:active}}))
  },{_id:'o',role:'CLINIC_OPERATOR'})
  assert.equal(result.averageRating,null)
})
test('patient cannot access operator data',()=>assert.rejects(operatorSummary({},{role:'PATIENT'})))
test('admin counts active and pending independently',async()=>{
  const now=new Date()
  const data=await adminSummary({
    users:{countDocuments:q=>q?.accountStatus==='pending'?2:7},
    appointments:{countDocuments:q=>{assert.deepEqual(q,{state:'confirmed',endAt:{$gt:now}});return 3}},
    doctors:aggregate([],p=>{assert.equal(p[1].$lookup.pipeline[0].$match.accountStatus,'active');assert.equal(p[3].$group._id,'$listing.department')})
  },now)
  assert.deepEqual(data,{users:7,pending:2,activeAppointments:3,departments:[]})
})

