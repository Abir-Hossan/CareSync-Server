import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import type {Store} from './database.ts'
import type {User} from './models.ts'
import {atomic} from './availability.ts'
import {Problem} from './auth.ts'
import {permitted,queueWindow} from './stages.ts'

export const transition=z.discriminatedUnion('stage',[
  z.strictObject({stage:z.literal('in-progress')}),
  z.strictObject({stage:z.literal('absent')}),
  z.strictObject({stage:z.literal('completed'),notes:z.string().trim().min(1).max(3000),
    prescription:z.string().trim().max(1500)})
])
export async function queue(store:Store,doctorUserId:string){
  const rows=await store.appointments.find({doctorUserId,state:'confirmed',...queueWindow(new Date())},
    {projection:{_id:1,startAt:1,stage:1,patientUserId:1}}).sort({startAt:1}).limit(50).toArray()
  return Promise.all(rows.map(async a=>({
    reference:a._id,startAt:a.startAt,stage:a.stage??'pending',
    patientName:(await store.users.findOne({_id:a.patientUserId,role:'PATIENT'},{projection:{fullName:1}}))?.fullName
  })))
}
export function advance(store:Store,doctor:User,reference:string,data:z.infer<typeof transition>){
  return atomic(store,doctor,async session=>{
    const now=new Date()
    const filter={_id:reference,doctorUserId:doctor._id,state:'confirmed' as const,...queueWindow(now)}
    const row=await store.appointments.findOne(filter,{session})
    if(!row)throw new Problem(404,'Visit unavailable')
    if(!permitted(row.stage,data.stage))throw new Problem(409,'Visit state changed')
    const document=data.stage==='completed'?{clinical:{notes:data.notes,prescription:data.prescription,issuedAt:now}}:{}
    const changed=await store.appointments.updateOne(filter,{$set:{stage:data.stage,updatedAt:now,...document}},{session})
    if(!changed.modifiedCount)throw new Problem(409,'Visit state changed')
    await store.events.insertOne({_id:randomUUID(),appointmentId:reference,actorId:doctor._id,
      role:'DOCTOR',type:data.stage,at:now},{session})
    return {stage:data.stage}
  })
}
