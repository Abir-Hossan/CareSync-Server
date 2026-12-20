import {directory,filters} from './directory.ts'
import {Router,type CookieOptions,type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {z} from 'zod'
import type {Store} from './database.ts'
import type {Settings} from './config.ts'
import {delivery,digest,login,Problem,register,requestReset,reset,type Delivery} from './auth.ts'
import {clinicAccess,cookieValue,doctorOwner,forbidden,requireAuth,requireRole} from './access.ts'
import {clinic,doctor,id,name,safe} from './models.ts'
import {assign,createClinic,found,review} from './provision.ts'

const ok=(res:Response,data:unknown=null)=>res.json({success:true,data})
const throttle=(limit:number)=>rateLimit({windowMs:15*60*1000,limit,standardHeaders:true,
  legacyHeaders:false,message:{success:false,message:'Too many attempts. Try again later.'}})

export function routes(store:Store,settings:Settings,send:Delivery=delivery(settings)){
  const api=Router()
  const cookie=settings.production?'__Host-caresync':'caresync'
  const options:CookieOptions={path:'/',httpOnly:true,secure:settings.production,sameSite:'lax'}
  const auth=requireAuth(store,cookie)
  const admin=requireRole('ADMIN')
  api.use((req,res,next)=>{
    res.set('Cache-Control','no-store')
    next()
  })
  const publicRead=throttle(180)
  api.get('/specialists',publicRead,async(req,res)=>{
    ok(res,await directory(store,filters.parse(req.query)))
  })
  api.get('/specialists/:id',publicRead,async(req,res)=>{
    z.strictObject({}).parse(req.query)
    const result=await directory(store,filters.parse({}),id.parse(req.params.id))
    ok(res,found(result.items[0]??null))
  })
  api.use((req,res,next)=>{
    z.strictObject({}).parse(req.query)
    if(!['GET','HEAD'].includes(req.method)){
      if(!settings.origins.has(req.headers.origin||'')||req.get('X-CareSync')!=='1')throw forbidden()
      if(!req.is('application/json'))throw new Problem(415,'JSON required')
    }
    next()
  })
  api.post('/auth/register',throttle(12),async(req,res)=>{
    ok(res.status(201),await register(store,req.body))
  })
  api.post('/auth/login',throttle(10),async(req,res)=>{
    const {raw,profile}=await login(store,req.body,settings.sessionMs)
    res.cookie(cookie,raw,{...options,maxAge:settings.sessionMs})
    ok(res,profile)
  })
  api.post('/auth/forgot-password',throttle(5),async(req,res)=>{
    await requestReset(store,req.body,settings,send)
    ok(res.status(202))
  })
  api.post('/auth/reset-password',throttle(10),async(req,res)=>{
    await reset(store,req.body)
    ok(res)
  })
  api.post('/auth/logout',async(req,res)=>{
    z.strictObject({}).parse(req.body)
    await store.sessions.deleteOne({_id:digest(cookieValue(req.headers.cookie,cookie))})
    res.clearCookie(cookie,options)
    ok(res)
  })
  api.get('/auth/me',auth,(req,res)=>{ok(res,safe(req.account!))})
  api.patch('/auth/me',auth,async(req,res)=>{
    const data=z.strictObject({fullName:name}).parse(req.body)
    ok(res,safe(found(await store.users.findOneAndUpdate({_id:req.account!._id,version:req.account!.version},
      {$set:{...data,updatedAt:new Date()}},{returnDocument:'after'}))))
  })
  api.patch('/doctors/:id',auth,requireRole('DOCTOR','ADMIN'),doctorOwner,async(req,res)=>{
    const data=doctor.pick({biography:true,specialization:true}).parse(req.body)
    const updated=found(await store.doctors.findOneAndUpdate({userId:id.parse(req.params.id)},
      {$set:{...data,published:false,updatedAt:new Date()}},{returnDocument:'after'}))
    ok(res,doctor.omit({listing:true,published:true}).strip().parse(updated))
  })
  api.patch('/clinics/:id',auth,requireRole('CLINIC_OPERATOR','ADMIN'),clinicAccess(store),async(req,res)=>{
    const data=clinic.pick({description:true}).parse(req.body)
    ok(res,found(await store.clinics.findOneAndUpdate({_id:id.parse(req.params.id),status:'active'},
      {$set:{...data,updatedAt:new Date()}},{returnDocument:'after'})))
  })
  api.get('/admin/applications',auth,admin,async(req,res)=>{
    const pending=await store.users.find({accountStatus:'pending'}).sort({createdAt:1}).limit(100).toArray()
    ok(res,pending.map(safe))
  })
  api.patch('/admin/users/:id/status',auth,admin,async(req,res)=>{
    ok(res,await review(store,req.account!._id,id.parse(req.params.id),req.body))
  })
  api.post('/admin/clinics',auth,admin,async(req,res)=>{
    ok(res.status(201),await createClinic(store,req.body))
  })
  api.post('/admin/clinics/:id/operators',auth,admin,async(req,res)=>{
    await assign(store,id.parse(req.params.id),req.body)
    ok(res)
  })
  return api
}
