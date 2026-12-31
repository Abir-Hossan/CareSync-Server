import {currency} from './currency.ts'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {id,type User} from './models.ts'
import {Problem} from './auth.ts'
import {atomic,inventory,lockAccount,lockClinic,conflict,duration,validTime,venue} from './availability.ts'
import type {Store} from './database.ts'

export const intent=z.strictObject({profileId:id,slotId:id,requestId:id,terms:z.string().regex(/^[a-f0-9]{64}$/)})
export const appointment=intent.extend({
  charge:z.object({id:z.string(),status:z.enum(['pending','paid','failed','cancelled','refund_requested']),created:z.date(),paidAt:z.date().optional(),refundRequestedAt:z.date().optional(),session:z.string().optional(),url:z.string().optional()}).optional(),
  expiresAt:z.date().optional(),expiredAt:z.date().optional(),
  stage:z.enum(['in-progress','completed','absent']).optional(),
  clinical:z.strictObject({notes:z.string(),prescription:z.string(),issuedAt:z.date()}).optional(),
  _id:id,patientUserId:id,doctorUserId:id,clinicId:id,specialist:z.string(),venue,
  startAt:z.date(),endAt:z.date(),durationMinutes:z.literal(30),mode:z.literal('in-person'),
  feeCents:z.int().min(0).max(99999999),currency:z.literal(currency),payment:z.enum(['at-clinic','online']),
  state:z.enum(['pending','confirmed','cancelled']),createdAt:z.date(),updatedAt:z.date(),cancelledAt:z.date().optional(),cancelledBy:id.optional()
}).refine(a=>+a.endAt-+a.startAt===duration&&+a.startAt%duration===0&&
  (a.state!=='cancelled'?!a.cancelledAt&&!a.cancelledBy:!!a.cancelledAt&&(!!a.expiredAt||a.cancelledBy===a.patientUserId)))
export type Appointment=z.infer<typeof appointment>
export type AppointmentEvent={_id:string,appointmentId:string,actorId:string,role:'PATIENT'|'DOCTOR',type:'in-progress'|'completed'|'absent'|'booked'|'confirmed'|'cancelled',at:Date}
function event(a:Appointment,type:AppointmentEvent['type']):AppointmentEvent{
  return {_id:randomUUID(),appointmentId:a._id,actorId:a.patientUserId,role:'PATIENT',type,at:a.updatedAt}
}
function basic(a:Appointment){
  return {reference:a._id,startAt:a.startAt,endAt:a.endAt,durationMinutes:a.durationMinutes,
    state:a.state,stage:a.stage,venue:venue.parse(a.venue)}
}
function receipt(a:Appointment){
  return {...basic(a),specialist:a.specialist,feeCents:a.feeCents,currency:a.currency,payment:a.payment,paymentStatus:a.charge?.status,cancelledAt:a.cancelledAt}
}

export function book(store:Store,patient:User,input:z.infer<typeof intent>,online=false,holdMs=600000){
  return atomic(store,patient,async session=>{
    const patientUserId=patient._id
    const prior=await store.appointments.findOne({patientUserId,requestId:input.requestId},{session})
    if(prior){
      if(prior.slotId!==input.slotId||prior.profileId!==input.profileId||prior.terms!==input.terms)
        conflict('Request already used.')
      return {created:false,data:receipt(prior)}
    }
    const {profile,offers}=await inventory(store,{_id:input.profileId},session)
    const offer=offers.find(o=>o.slotId===input.slotId&&o.terms===input.terms)
    if(!offer)conflict()
    await lockAccount(store,session,profile.userId,'DOCTOR')
    await lockClinic(store,session,offer.clinicId)
    const active=await store.appointments.countDocuments({patientUserId,state:{$in:['pending','confirmed']},startAt:{$gt:new Date()}},{session,limit:3})
    if(active>=3)conflict('You already have three upcoming appointments.')
    const result=await store.doctors.updateOne({_id:profile._id,published:true,verificationStatus:'verified',
      'listing.slots.reservation.slotId':input.slotId},
      {$pull:{'listing.slots':{'reservation.slotId':input.slotId}},$set:{updatedAt:new Date()}},{session})
    if(!result.modifiedCount||!validTime(offer.at))conflict()
    const now=new Date()
    const a=appointment.parse({...input,...(online&&holdMs&&(profile.listing?.feeCents??0)>0?{expiresAt:new Date(Math.min(+offer.at,+now+holdMs))}:{}),_id:randomUUID(),patientUserId,doctorUserId:profile.userId,
      clinicId:offer.clinicId,specialist:profile.professionalName,venue:offer.venue,
      startAt:offer.at,endAt:new Date(+offer.at+duration),durationMinutes:30,mode:'in-person',
      feeCents:profile.listing?.feeCents,currency:currency,payment:online?'online':'at-clinic',state:online&&(profile.listing?.feeCents??0)>0?'pending':'confirmed',createdAt:now,updatedAt:now})
    await store.appointments.insertOne(a,{session})
    await store.events.insertMany(a.state==='pending'?[event(a,'booked')]:[event(a,'booked'),event(a,'confirmed')],{session})
    return {created:true,data:receipt(a)}
  })
}

export function cancel(store:Store,patient:User,reference:string){
  return atomic(store,patient,async session=>{
    const owner={_id:reference,patientUserId:patient._id}
    const now=new Date()
    const a=await store.appointments.findOneAndUpdate({...owner,'charge.status':{$nin:['paid','pending']},state:{$in:['pending','confirmed']},startAt:{$gt:now}},
      {$set:{state:'cancelled',cancelledAt:now,cancelledBy:patient._id,updatedAt:now}},{session,returnDocument:'after'})
    if(!a){
      if(!await store.appointments.findOne(owner,{session}))throw new Problem(404,'Appointment unavailable')
      conflict('Appointment cannot be cancelled.')
    }
    await store.events.insertOne(event(a,'cancelled'),{session})
    return receipt(a)
  })
}

export const pageQuery=z.strictObject({page:z.string().regex(/^[1-9]\d{0,3}$/).default('1').transform(Number),
  view:z.enum(['upcoming','past','cancelled']).default('upcoming'),date:z.iso.date().optional()})
export async function list(store:Store,actor:User,q:z.infer<typeof pageQuery>){
  const doctor=actor.role==='DOCTOR'
  if(doctor&&q.view!=='upcoming')throw new Problem(403,'Upcoming schedule only')
  const now=new Date()
  const direction=q.view==='upcoming'?1:-1
  const day=q.date?new Date(q.date):null
  const rows=await store.appointments.find({
    ...(doctor?{doctorUserId:actor._id}:{patientUserId:actor._id}),
    state:q.view==='cancelled'?'cancelled':doctor?'confirmed':{$in:['confirmed','pending']},
    startAt:{$type:'date',...(day?{$gte:day,$lt:new Date(+day+86400000)}:{}),
      ...(q.view==='past'?{$lte:now}:q.view==='upcoming'?{$gt:now}:{})}
  }).sort({startAt:direction,_id:direction}).skip((q.page-1)*10).limit(11).toArray()
  const items=await Promise.all(rows.slice(0,10).map(async a=>doctor?
    {...basic(a),patientName:(await store.users.findOne({_id:a.patientUserId,role:'PATIENT'},
      {projection:{fullName:1}}))?.fullName}:receipt(a)))
  return {items,more:rows.length>10}
}






