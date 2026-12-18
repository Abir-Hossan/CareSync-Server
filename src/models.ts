import {z} from 'zod'

export const id=z.uuid()
export const role=z.enum(['PATIENT','DOCTOR','CLINIC_OPERATOR','ADMIN'])
export const status=z.enum(['pending','active','suspended','rejected'])
export const name=z.string().trim().min(2).max(100).regex(/^[^<>\p{Cc}]+$/u)
export const email=z.string().trim().max(254).pipe(z.email()).transform(v=>v.toLowerCase())
export const password=z.string().min(15).max(128).regex(/[a-z]/).regex(/[A-Z]/)
export const secret=z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const credentials=z.strictObject({email,password:z.string().min(1).max(128)})
export const registration=z.strictObject({fullName:name,email,password,
  dateOfBirth:z.iso.date().refine(v=>v<=new Date().toISOString().slice(0,10)).optional(),
  role:z.enum(['PATIENT','DOCTOR','CLINIC_OPERATOR']).default('PATIENT')})
const times={createdAt:z.date(),updatedAt:z.date()}
export const user=z.strictObject({_id:id,normalizedEmail:email,fullName:name,role,accountStatus:status,
  dateOfBirth:z.iso.date().optional(),emailVerified:z.boolean(),passwordHash:z.string().min(64),
  bootstrapAdmin:z.literal(true).optional(),version:z.number().int().nonnegative(),lastLoginAt:z.date().optional(),
  resetHash:z.string().length(64).optional(),resetExpires:z.date().optional(),...times})
export type User=z.infer<typeof user>
export const doctor=z.strictObject({_id:id,userId:id,professionalName:name,
  biography:z.string().trim().max(1500),specialization:name.optional(),
  verificationStatus:z.enum(['pending','verified']),...times})
export const clinic=z.strictObject({_id:id,name,description:z.string().trim().max(1000),status,...times})
export const membership=z.strictObject({_id:id,userId:id,clinicId:id,createdAt:z.date()})
export const session=z.strictObject({_id:z.string().length(64),userId:id,version:z.number().int(),
  expiresAt:z.date(),createdAt:z.date()})
export function safe(u:User){
  return {id:u._id,email:u.normalizedEmail,fullName:u.fullName,role:u.role,
    accountStatus:u.accountStatus,emailVerified:u.emailVerified}
}
