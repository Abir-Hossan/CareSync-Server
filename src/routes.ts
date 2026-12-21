import {inventory,manage,slotInput} from './availability.ts'
import {book,cancel,intent,list,pageQuery} from './appointments.ts'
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
    const data=found(result.items[0]??null)
    const {offers,profile}=await inventory(store,{_id:id.parse(req.params.id)})
    ok(res,{...data,professionalName:profile.professionalName,feeCents:profile.listing?.feeCents,offers:offers.map(({at,slotId,terms,venue})=>({at,slotId,terms,venue}))})
  })
  const reads=throttle(120)
  const writes=throttle(60)
  api.get('/appointments',auth,requireRole('PATIENT','DOCTOR'),reads,async(req,res)=>{
    ok(res,await list(store,req.account!,pageQuery.parse(req.query)))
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
      {$set:{...data,updatedAt:new Date()}},{returnDocument:'after',projection:{bookingRevision:0}}))))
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
      {$set:{...data,updatedAt:new Date()}},{returnDocument:'after',projection:{bookingRevision:0}})))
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
  const patient=requireRole('PATIENT')
  const doctorOnly=requireRole('DOCTOR')
  api.post('/appointments',auth,patient,writes,async(req,res)=>{
    const result=await book(store,req.account!,intent.parse(req.body))
    ok(res.status(result.created?201:200),result.data)
  })
  api.patch('/appointments/:id',auth,patient,writes,async(req,res)=>{
    z.strictObject({state:z.literal('cancelled')}).parse(req.body)
    ok(res,await cancel(store,req.account!,id.parse(req.params.id)))
  })
  api.get('/availability',auth,doctorOnly,reads,async(req,res)=>{
    const {venues,offers,enabled,slots}=await inventory(store,{userId:req.account!._id})
    ok(res,{venues,offers,enabled:!!enabled,unavailable:slots.flatMap(s=>
      s.reservation&&s.at>new Date()&&!offers.some(o=>o.slotId===s.reservation?.slotId)?
        [{at:s.at,slotId:s.reservation.slotId}]:[])})
  })
  api.post('/availability',auth,doctorOnly,writes,async(req,res)=>{
    await manage(store,req.account!,slotInput.parse(req.body))
    ok(res.status(201))
  })
  api.patch('/availability/:id',auth,doctorOnly,writes,async(req,res)=>{
    z.strictObject({action:z.literal('remove')}).parse(req.body)
    await manage(store,req.account!,{remove:id.parse(req.params.id)})
    ok(res)
  })
  return api
}
