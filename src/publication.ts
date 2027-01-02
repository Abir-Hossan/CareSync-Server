import {z} from 'zod'
import {doctor,email,id,name,listing} from './models.ts'
import type {ClientSession} from 'mongodb'
import {professional,details,reviewed} from './onboarding.ts'
import {venue,lockClinic,lockAccount} from './availability.ts'
import {Problem} from './auth.ts'
import type {Store} from './database.ts'

async function inspectDoctor(store:Store,userId:string){
  const account=await store.users.findOne({_id:userId,role:'DOCTOR',accountStatus:'active'})
  if(!account)throw new Problem(404,'Active doctor not found')
  const profile=await store.doctors.findOne({userId:account._id,verificationStatus:'verified'})
  if(!profile)throw new Problem(404,'Verified profile not found')
  const clinics=await store.clinics.find({status:'active'}).sort({name:1}).limit(100).toArray()
  return {doctorUserId:account._id,doctorName:account.fullName,doctorEmail:account.normalizedEmail,
    profileId:profile._id,professionalName:profile.professionalName,biography:profile.biography,
    specialization:profile.specialization,updatedAt:profile.updatedAt,published:profile.published??false,
    listing:profile.listing,clinics:clinics.flatMap(c=>{
      const parsed=venue.safeParse(c)
      return parsed.success?[{id:c._id,...parsed.data,city:c.city}]:[]
    })}
}
export async function inspectDoctorPublication(store:Store,userId:string){return inspectDoctor(store,id.parse(userId))}
export async function inspectPublication(store:Store,input:unknown){
  const {email:address}=z.strictObject({email}).parse(input)
  const account=await store.users.findOne({normalizedEmail:address,role:'DOCTOR',accountStatus:'active'})
  if(!account)throw new Problem(404,'Active doctor not found')
  return inspectDoctor(store,account._id)
}
export async function publishReviewed(store:Store,input:unknown,audit?:{actor:string,session:ClientSession}){
  const data=z.strictObject({profileId:id,expectedUpdatedAt:z.iso.datetime(),department:name,
    feeCents:z.int().min(0).max(99999999),clinicIds:z.array(id).min(1).max(20),reviewed:z.literal(true)})
    .refine(d=>new Set(d.clinicIds).size===d.clinicIds.length).parse(input)
  const session=audit?.session,expected=new Date(data.expectedUpdatedAt)
  const profile=await store.doctors.findOne({_id:data.profileId,verificationStatus:'verified',updatedAt:expected},{session})
  if(!profile)throw new Problem(409,'Profile changed or is not verified; inspect again')
  const account=await store.users.findOne({_id:profile.userId,role:'DOCTOR',accountStatus:'active'},{session})
  if(!account)throw new Problem(403,'Doctor is not active')
  if(audit){
    if(!reviewed(account)||!professional.safeParse(details(profile)).success)
      throw new Problem(409,'Review credentials and complete profile first')
    await lockAccount(store,audit.session,account._id,'DOCTOR',account.version)
    for(const key of data.clinicIds)await lockClinic(store,audit.session,key)
    if(await store.appointments.findOne({doctorUserId:account._id,clinicId:{$nin:data.clinicIds},
      state:{$ne:'cancelled'},startAt:{$gt:new Date()}},{session}))
      throw new Problem(409,'Resolve future visits before removing a clinic')
  }
  const clinics=await store.clinics.find({_id:{$in:data.clinicIds},status:'active'},{session}).toArray()
  if(clinics.length!==data.clinicIds.length||clinics.some(c=>!venue.safeParse(c).success))
    throw new Problem(400,'Choose active clinics with address and time zone')
  if(profile.listing?.slots?.some(s=>s.reservation&&!data.clinicIds.includes(s.reservation.clinicId)))
    throw new Problem(409,'Remove affected open slots through scheduling before changing clinic affiliations')
  const updatedAt=new Date(Math.max(Date.now(),+expected+1))
  const next=listing.parse({...profile.listing,department:data.department,feeCents:data.feeCents,
    clinicIds:data.clinicIds,modes:[...new Set([...(profile.listing?.modes??[]),'in-person'])],slots:profile.listing?.slots??[]})
  doctor.parse({...profile,listing:next,published:true,updatedAt})
  const updated=await store.doctors.updateOne({_id:profile._id,userId:profile.userId,verificationStatus:'verified',updatedAt:expected},
    {$set:{listing:next,published:true,updatedAt}},{session})
  if(!updated.modifiedCount)throw new Problem(409,'Profile changed; inspect again')
  if(audit)await store.publications.insertOne({actor:audit.actor,profileId:profile._id,at:updatedAt,expected,
    clinicIds:data.clinicIds,department:data.department,feeCents:data.feeCents},{session})
  return {profileId:profile._id,published:true,updatedAt}
}
