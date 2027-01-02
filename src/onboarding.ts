import {z} from 'zod'
import {doctor,listing,type User} from './models.ts'
import {venue} from './availability.ts'
import type {Store} from './database.ts'

export const professional=doctor.pick({professionalName:true,biography:true,specialization:true}).extend({
  specialization:doctor.shape.specialization.unwrap(),biography:z.string().trim().min(1).max(1500),
  qualifications:listing.shape.qualifications.unwrap().min(1),years:listing.shape.years.unwrap(),
  conditions:listing.shape.conditions.unwrap()
})
export function details(p:z.infer<typeof doctor>){
  return {professionalName:p.professionalName,biography:p.biography,specialization:p.specialization,
    qualifications:p.listing?.qualifications??[],years:p.listing?.years,conditions:p.listing?.conditions??[]}
}
export function reviewed(u:User){
  const last=u.decisions?.at(-1)
  return !!u.evidence?.document&&last?.decision==='active'&&last.evidenceAt?.getTime()===u.evidence.submittedAt.getTime()
}
export async function onboarding(store:Store,u:User){
  const p=await store.doctors.findOne({userId:u._id})
  const clinics=await store.clinics.find({_id:{$in:p?.listing?.clinicIds??[]},status:'active'}).limit(20).toArray()
  const checks={
    'Active account':u.accountStatus==='active',
    'Doctor profile':!!p,
    'Credential verification':p?.verificationStatus==='verified'&&reviewed(u),
    'Professional details':!!p&&professional.safeParse(details(p)).success,
    'Active clinic':clinics.some(c=>venue.safeParse(c).success),
    'Published listing':!!p?.published,
    'In-person consultation fee':!!p?.listing?.modes?.includes('in-person')&&listing.shape.feeCents.unwrap().safeParse(p.listing.feeCents).success
  }
  const outstanding=Object.keys(checks).filter(k=>!checks[k as keyof typeof checks])
  return {accountStatus:u.accountStatus,checks,eligible:!outstanding.length,profile:p?details(p):null,
    next:!outstanding.length?'Manage your schedule.':outstanding.includes('Professional details')&&p?
      'Complete your professional profile in the Doctor dashboard.':'Ask an administrator to review your credentials, clinic and publication.'}
}
