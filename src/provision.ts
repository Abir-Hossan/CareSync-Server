import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {reviewed} from './onboarding.ts'
import {Problem} from './auth.ts'
import {clinic,doctor,id,membership,name,safe,status} from './models.ts'
import type {Store} from './database.ts'

export function found<T>(value:T|null){
  if(!value)throw new Problem(404,'Record not found')
  return value
}
export async function review(store:Store,actor:string,target:string,input:unknown){
  const {accountStatus,confirmed,evidenceAt}=z.strictObject({confirmed:z.literal(true).optional(),evidenceAt:z.iso.datetime().optional(),accountStatus:status.exclude(['pending'])}).parse(input)
  const u=found(await store.users.findOne({_id:target}))
  if(u._id===actor||u.role==='ADMIN')throw new Problem(403,'Access denied')
  if(u.role==='DOCTOR'&&u.accountStatus===accountStatus&&(accountStatus!=='active'||reviewed(u)))throw new Problem(409,'Already reviewed')
  if(accountStatus==='active' && u.role==='DOCTOR'){
    if(!u.evidence?.document||!confirmed||evidenceAt!==u.evidence.submittedAt.toISOString())throw new Problem(409,'Credentials must be reviewed before activation')
    const now=new Date()
    const profile=doctor.parse({_id:randomUUID(),userId:u._id,professionalName:u.fullName,
      biography:'',verificationStatus:'verified',createdAt:now,updatedAt:now})
    await store.doctors.updateOne({userId:u._id},{$setOnInsert:profile},{upsert:true})
  }
  // Provision first. A partial failure cannot activate an unprovisioned doctor.
  const result=await store.users.findOneAndUpdate({_id:target,version:u.version},
    {$set:{decisions:[...(u.decisions??[]),{actor,at:new Date(),version:u.version,decision:accountStatus,evidenceAt:u.evidence?.submittedAt}],accountStatus,reviewedBy:actor,reviewedAt:new Date(),updatedAt:new Date()},$inc:{version:1},$unset:{resetHash:'',resetExpires:''}},
    {returnDocument:'after'})
  if(!result)throw new Problem(409,'Account changed during review')
  return safe(result)
}
export async function createClinic(store:Store,input:unknown){
  const data=z.strictObject({name,description:clinic.shape.description.min(1),city:name,
    address:z.string().trim().min(1).max(200),timeZone:clinic.shape.timeZone.unwrap()}).parse(input)
  const now=new Date()
  const record=clinic.parse({...data,_id:randomUUID(),status:'active',createdAt:now,updatedAt:now})
  await store.clinics.insertOne(record)
  return record
}
export async function assign(store:Store,clinicId:string,input:unknown){
  const {userId}=z.strictObject({userId:id}).parse(input)
  found(await store.users.findOne({_id:userId,role:'CLINIC_OPERATOR',accountStatus:'active'}))
  found(await store.clinics.findOne({_id:clinicId,status:'active'}))
  const row=membership.parse({_id:randomUUID(),userId,clinicId,createdAt:new Date()})
  await store.operators.updateOne({userId,clinicId},{$setOnInsert:row},{upsert:true})
}

