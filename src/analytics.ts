import {currency} from './currency.ts'
import type {Store} from './database.ts'
import type {User} from './models.ts'

export async function revenue(store:Store,scope:Record<string,unknown>){
  return store.appointments.aggregate([
    {$match:{...scope,'charge.status':'paid','charge.paidAt':{$type:'date'}}},
    {$group:{_id:{$dateToString:{date:'$charge.paidAt',format:'%Y-%m',timezone:'UTC'}},cents:{$sum:'$feeCents'}}},
    {$sort:{_id:-1}}
  ]).toArray()
}
export async function operatorSummary(store:Store,user:Pick<User,'role'|'_id'>){
  if(user.role!=='DOCTOR' && user.role!=='CLINIC_OPERATOR')throw Error('Invalid analytics scope')
  const doctor=user.role==='DOCTOR'
  const ids=doctor?[]:await store.operators.distinct('clinicId',{userId:user._id})
  const clinics=doctor?[]:await store.clinics.distinct('_id',{_id:{$in:ids},status:'active'})
  const scope=doctor?{doctorUserId:user._id}:{clinicId:{$in:clinics}}
  const monthly=await store.appointments.aggregate([
    {$match:{...scope,state:'confirmed'}},
    {$group:{_id:{$dateToString:{date:'$startAt',format:'%Y-%m',timezone:'UTC'}},
      appointments:{$sum:1},scheduledCents:{$sum:'$feeCents'}}},
    {$project:{_id:0,month:'$_id',appointments:1,scheduledCents:1}},
    {$sort:{month:-1}},{$limit:12}
  ]).toArray()
  const ratings=doctor?await store.doctors.aggregate([
    {$match:{userId:user._id}},{$unwind:'$listing.reviews'},
    {$match:{'listing.reviews.published':true}},
    {$group:{_id:null,average:{$avg:'$listing.reviews.score'}}}
  ]).toArray():[]
  const income=await revenue(store,scope)
  const profile=doctor?await store.doctors.findOne({userId:user._id},{projection:{published:1,verificationStatus:1,'listing.clinicIds':1}}):null
  const associated=doctor?(profile?.listing?.clinicIds??[]):ids
  const venues=await store.clinics.find({_id:{$in:associated}},{projection:doctor?{_id:0,name:1,city:1,address:1,status:1}:{_id:1,name:1,city:1,address:1,status:1,description:1}}).sort({name:1}).limit(100).toArray()
  return {income,monthly,averageRating:ratings[0]?.average??null,revenueCents:income.reduce((n,r)=>n+r.cents,0),currency:currency,
    clinics:venues,...(doctor?{published:profile?.published===true,verificationStatus:profile?.verificationStatus??null}:{})}
}

export async function adminSummary(store:Store,now=new Date()){
  const [users,activeAppointments,pending,departments]=await Promise.all([
    store.users.countDocuments(),
    store.appointments.countDocuments({state:'confirmed',endAt:{$gt:now}}),
    store.users.countDocuments({accountStatus:'pending'}),
    store.doctors.aggregate([
      {$match:{published:true,verificationStatus:'verified','listing.department':{$type:'string'}}},
      {$lookup:{from:'users',localField:'userId',foreignField:'_id',as:'eligible',pipeline:[{$match:{role:'DOCTOR',accountStatus:'active'}},{$project:{_id:1}}]}},
      {$match:{'eligible.0':{$exists:true}}},
      {$group:{_id:'$listing.department',providers:{$sum:1}}},
      {$sort:{providers:-1,_id:1}},{$limit:5}
    ]).toArray()
  ])
  return {users,activeAppointments,pending,departments}
}


