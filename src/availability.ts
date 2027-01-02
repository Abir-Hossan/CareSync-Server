import {randomUUID} from 'node:crypto'
import {MongoServerError,type ClientSession} from 'mongodb'
import {z} from 'zod'
import {digest,Problem} from './auth.ts'
import type {Store} from './database.ts'
import {id,zone,name,type User} from './models.ts'

export const duration=30*60000
const horizon=180*86400000
export const slotInput=z.strictObject({clinicId:id,at:z.iso.datetime().transform(s=>new Date(s))})
export function validTime(at:Date){
  const delta=+at-Date.now()
  return delta>0&&delta<=horizon&&+at%duration===0
}
export const venue=z.object({name,address:z.string().trim().min(1).max(200),timeZone:zone})
export function conflict(message='Availability changed. Please refresh.'):never{throw new Problem(409,message)}

export async function atomic<T>(store:Store,actor:User,work:(s:ClientSession)=>Promise<T>){
  const client=store.client
  try{
    return await client.withSession(session=>session.withTransaction(async()=>{
      // A real write serializes all bookings and cancellations for one patient.
      await lockAccount(store,session,actor._id,actor.role,actor.version)
      return work(session)
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},timeoutMS:10000}))
  }catch(e){
    if(e instanceof Problem||e instanceof z.ZodError)throw e
    if(e instanceof MongoServerError&&e.code===11000)conflict('This time is already reserved.')
    throw new Problem(503,'Scheduling unavailable. Check your schedule before retrying.')
  }
}
export async function lockAccount(store:Store,session:ClientSession,userId:string,role:User['role'],version?:number){
  const result=await store.users.updateOne({_id:userId,accountStatus:'active',role,
    ...(version===undefined?{}:{version})},{$inc:{bookingRevision:1}},{session})
  if(!result.matchedCount)throw new Problem(403,'Account unavailable')
}

export async function inventory(store:Store,selector:{userId:string}|{_id:string},session?:ClientSession){
  const profile=await store.doctors.findOne({...selector,published:true,verificationStatus:'verified'},{session})
  if(!profile||!await store.users.findOne({_id:profile.userId,role:'DOCTOR',accountStatus:'active'},{session,projection:{_id:1}}))
    throw new Problem(404,'Specialist unavailable')
  const listing=profile.listing
  const clinics=await store.clinics.find({_id:{$in:listing?.clinicIds??[]},status:'active'},{session}).toArray()
  const venues=clinics.flatMap(c=>{
    const v=venue.safeParse(c)
    return v.success?[{clinicId:c._id,...v.data}]:[]
  })
  const slots=listing?.slots??[]
  const feeCents=listing?.feeCents
  const enabled=listing?.modes?.includes('in-person')&&z.int().min(0).max(99999999).safeParse(feeCents).success
  const offers=slots.flatMap(({at,mode,reservation})=>{
    if(!enabled||mode!=='in-person'||!reservation||!validTime(at))return []
    const clinic=venues.find(c=>c.clinicId===reservation.clinicId)
    if(!clinic)return []
    const {slotId}=reservation
    const terms=digest(JSON.stringify([profile._id,profile.professionalName,clinic,at,slotId,feeCents]))
    return [{slotId,at,terms,venue:venue.parse(clinic),clinicId:clinic.clinicId}]
  }).sort((a,b)=>+a.at-+b.at)
  return {profile,offers,venues,slots,enabled}
}

export function manage(store:Store,actor:User,change:z.infer<typeof slotInput>|{remove:string}){
  return atomic(store,actor,async session=>{
    const {profile,slots,venues,enabled}=await inventory(store,{userId:actor._id},session)
    const future=slots.filter(s=>!s.reservation||+s.at>Date.now())
    if('remove' in change){
      const index=future.findIndex(s=>s.reservation?.slotId===change.remove)
      if(index<0)conflict('Only open future slots can be removed.')
      future.splice(index,1)
    }else{
      const {clinicId,at}=change
      if(!validTime(at))throw new Problem(400,'Choose a future half hour within 180 days.')
      if(!enabled||!venues.some(v=>v.clinicId===clinicId))conflict('Check clinic and published fee.')
      await lockClinic(store,session,clinicId)
      if(future.length>=300||future.some(s=>Math.abs(+s.at-+at)<duration)||
        await store.appointments.findOne({doctorUserId:actor._id,state:{$in:['pending','confirmed']},startAt:at},{session}))
        conflict('Time overlaps or schedule is full.')
      future.push({mode:'in-person',at,reservation:{slotId:randomUUID(),clinicId}})
    }
    await store.doctors.updateOne({_id:profile._id,userId:actor._id},
      {$set:{'listing.slots':future,updatedAt:new Date()}},{session})
  })
}

export async function lockClinic(store:Store,session:ClientSession,clinicId:string){
  const result=await store.clinics.updateOne({_id:clinicId,status:'active'},{$inc:{bookingRevision:1}},{session})
  if(!result.matchedCount)conflict()
}

