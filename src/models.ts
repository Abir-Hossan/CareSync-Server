import {png} from './image.ts'
import {z} from 'zod'

export const id=z.uuid()
export const role=z.enum(['PATIENT','DOCTOR','CLINIC_OPERATOR','ADMIN'])
export const status=z.enum(['pending','active','suspended','rejected'])
export const name=z.string().trim().min(2).max(100).regex(/^[^<>\p{Cc}]+$/u)
export const email=z.string().trim().max(254).pipe(z.email()).transform(v=>v.toLowerCase())
export const password=z.string().min(15).max(128).regex(/[a-z]/).regex(/[A-Z]/)
export const secret=z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const credentials=z.strictObject({email,password:z.string().min(1).max(128)})
export const registration=z.strictObject({fullName:name,email,password,licenseNumber:name.optional(),credential:png.optional(),
  dateOfBirth:z.iso.date().refine(v=>v<=new Date().toISOString().slice(0,10)).optional(),
  role:z.enum(['PATIENT','DOCTOR','CLINIC_OPERATOR']).default('PATIENT')})
const times={createdAt:z.date(),updatedAt:z.date()}
export const profileFields={
  bio:z.string().trim().max(500).optional(),
  phone:z.string().trim().regex(/^(?:[+]?[0-9][0-9 ()-]{5,22}[0-9])?$/).optional()
}
export const user=z.strictObject({...profileFields,
  avatar:z.string().optional(),avatarUrl:z.string().optional(),googleSubject:z.string().optional(),
  evidence:z.strictObject({licenseNumber:name,document:z.string(),submittedAt:z.date()}).optional(),
  decisions:z.array(z.strictObject({actor:id,at:z.date(),decision:status,version:z.int(),evidenceAt:z.date().optional()})).optional(),
  reviewedBy:id.optional(),reviewedAt:z.date().optional(),bookingRevision:z.int().optional(),_id:id,normalizedEmail:email,fullName:name,role,accountStatus:status,
  dateOfBirth:z.iso.date().optional(),emailVerified:z.boolean(),passwordHash:z.string().min(64),
  bootstrapAdmin:z.literal(true).optional(),version:z.number().int().nonnegative(),lastLoginAt:z.date().optional(),
  resetHash:z.string().length(64).optional(),resetExpires:z.date().optional(),...times})
export type User=z.infer<typeof user>
export const mode=z.enum(['online','in-person'])
const review=z.strictObject({
  published:z.boolean(),score:z.int().min(1).max(5),text:z.string().trim().min(1).max(800),
  date:z.iso.date()
})
// Only a trusted publisher populates this object. No self-service write route.
export const zone=z.string().max(80).refine(v=>{
  if(!/^(UTC|[A-Za-z_]+\/[A-Za-z0-9_+/-]+)$/.test(v))return false
  try{new Intl.DateTimeFormat('en',{timeZone:v});return true}catch{return false}
})
export const listing=z.strictObject({
  department:name.optional(),title:name.optional(),registration:name.optional(),
  photo:z.string().regex(/^[a-z0-9-]+[.]png$/).max(100).optional(),
  years:z.int().min(0).max(100).optional(),
  feeCents:z.int().min(0).max(99999999).optional(),
  conditions:z.array(name).max(40).optional(),
  qualifications:z.array(z.string().trim().min(1).max(180)).max(20).optional(),
  clinicIds:z.array(id).max(20).optional(),
  modes:z.array(mode).max(2).optional(),
  slots:z.array(z.strictObject({at:z.date(),mode,reservation:z.strictObject({slotId:id,clinicId:id}).optional()})).max(300).optional(),
  reviews:z.array(review).max(100).optional()
}).refine(data=>data.slots?.every(slot=>data.modes?.includes(slot.mode))??true)
export const doctor=z.strictObject({_id:id,userId:id,professionalName:name,published:z.boolean().optional(),listing:listing.optional(),
  biography:z.string().trim().max(1500),specialization:name.optional(),
  verificationStatus:z.enum(['pending','verified']),...times})
export const clinic=z.strictObject({bookingRevision:z.int().optional(),_id:id,name,timeZone:zone.optional(),city:name.optional(),address:z.string().trim().max(200).optional(),description:z.string().trim().max(1000),status,...times})
export const membership=z.strictObject({_id:id,userId:id,clinicId:id,createdAt:z.date()})
export const session=z.strictObject({_id:z.string().length(64),userId:id,version:z.number().int(),
  expiresAt:z.date(),createdAt:z.date()})
export function safe(u:User){
  return {id:u._id,email:u.normalizedEmail,fullName:u.fullName,role:u.role,
    accountStatus:u.accountStatus,emailVerified:u.emailVerified}
}



