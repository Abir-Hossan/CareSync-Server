import {initiate,history,reconcile} from './payments.ts'
import {googleLink,googleLogin,hostAvatar,nonce} from './providers.ts'
import {png} from './image.ts'
import {suggest} from './assistant.ts'
import {advance,queue,transition} from './consultations.ts'
import {adminSummary,operatorSummary,revenue} from './analytics.ts'
import {atomic,inventory,lockClinic,manage,slotInput} from './availability.ts'
import {book,cancel,intent,list,pageQuery} from './appointments.ts'
import {directory,filters} from './directory.ts'
import {Router,type CookieOptions,type Response,type RequestHandler} from 'express'
import {isIP} from 'node:net'
import {rateLimit} from 'express-rate-limit'
import {z} from 'zod'
import type {Store} from './database.ts'
import type {Settings} from './config.ts'
import {delivery,digest,identify,login,Problem,register,requestReset,reset,type Delivery} from './auth.ts'
import {clinicAccess,cookieValue,doctorOwner,forbidden,requireAuth,requireRole} from './access.ts'
import {clinic,doctor,email,id,name,profileFields,safe} from './models.ts'
import {onboarding,professional} from './onboarding.ts'
import {assign,createClinic,found,review} from './provision.ts'
import {inspectDoctorPublication,publishReviewed} from './publication.ts'

const ok=(res:Response,data:unknown=null)=>res.json({success:true,data})
const makeThrottle=(limit:number,staging:boolean):RequestHandler=>{
  const limiter=rateLimit({windowMs:15*60*1000,limit,standardHeaders:true,
    legacyHeaders:false,...(staging?{keyGenerator:()=> 'staging-shared'}:{}),message:{success:false,message:'Too many attempts. Try again later.'}})
  return (req,res,next)=>{
    // Async authentication can finish after the peer has closed its socket.
    // Stop that request here; do not advance it into a protected handler.
    if(res.destroyed||res.writableEnded||req.socket.destroyed)return
    // A live request without a valid IP must fail closed, never share a fallback key.
    if(!req.ip||!isIP(req.ip))return next(new Problem(400,'Request IP unavailable'))
    return limiter(req,res,next)
  }
}

export function routes(store:Store,settings:Settings,send?:Delivery,assistantSend:typeof fetch=fetch){
  const api=Router()
  const throttle=(limit:number)=>makeThrottle(limit,settings.staging)
  const cookie=settings.production?'__Host-caresync':'caresync'
  const options:CookieOptions={path:'/',httpOnly:true,secure:settings.production,sameSite:'lax'}
  const auth=requireAuth(store,cookie,settings.jwtKey)
  const admin=requireRole('ADMIN')
  api.use((req,res,next)=>{
    res.set('Cache-Control','no-store')
    next()
  })
  const googleCookie=cookie+'-google'
  const googleLinkCookie=cookie+'-google-link'
  const googleUrl=(state:string)=>'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
    state,client_id:settings.googleId!,redirect_uri:settings.origin+'/api/auth/google/callback',
    response_type:'code',scope:'openid email profile'})
  api.get('/auth/google',throttle(15),(_req,res)=>{
    if(!settings.googleId)return res.redirect(settings.client+'/login?google=disabled')
    const state=nonce()
    res.cookie(googleCookie,state,{...options,maxAge:300000})
    res.redirect(googleUrl(state))
  })
  api.get('/auth/google/link',auth,throttle(15),(_req,res)=>{
    if(!settings.googleId)return res.redirect(settings.client+'/account?google=disabled')
    const state=nonce()
    res.cookie(googleLinkCookie,state,{...options,maxAge:300000})
    res.redirect(googleUrl(state))
  })
  api.get('/auth/google/callback',throttle(15),async(req,res)=>{
    const linkState=cookieValue(req.headers.cookie,googleLinkCookie)
    const state=cookieValue(req.headers.cookie,googleCookie)
    res.clearCookie(googleCookie,options)
    res.clearCookie(googleLinkCookie,options)
    if(!settings.googleId||req.query.error||typeof req.query.code!=='string'||!req.query.code)
      return res.redirect(settings.client+(linkState?'/account?google=cancelled':'/login?google=cancelled'))
    if(linkState){
      if(linkState!==req.query.state)return res.redirect(settings.client+'/account?google=cancelled')
      try{
        const current=await identify(store,cookieValue(req.headers.cookie,cookie),settings.jwtKey)
        if(!current)return res.redirect(settings.client+'/login?google=link-required')
        await googleLink(store,settings,req.query.code,current._id)
        return res.redirect(settings.client+'/account?google=linked')
      }catch{return res.redirect(settings.client+'/account?google=link-failed')}
    }
    if(!state||state!==req.query.state)return res.redirect(settings.client+'/login?google=cancelled')
    try{
      const raw=await googleLogin(store,settings,req.query.code)
      res.cookie(cookie,raw,{...options,maxAge:settings.sessionMs})
      res.redirect(settings.client+'/account')
    }catch{res.redirect(settings.client+'/login?google=failed')}
  })
  const publicRead=throttle(180)
  api.get('/capabilities',publicRead,(_req,res)=>{
    ok(res,{google:!!settings.googleId,recovery:!settings.recoveryDisabled&&!!(settings.webhook||send),assistant:!!settings.assistant,payments:!!settings.merchant})
  })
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
  api.get('/clinics',publicRead,async(_req,res)=>{
    const clinics=await store.clinics.find({status:'active'},
      {projection:{_id:0,name:1,city:1,address:1,description:1}}).sort({name:1}).limit(100).toArray()
    ok(res,clinics)
  })
  api.post('/contact',throttle(5),async(req,res)=>{
    const message=z.string().trim().min(10).max(1500)
    const data=z.strictObject({name,email,subject:name,message}).parse(req.body)
    await store.inquiries.insertOne({...data,createdAt:new Date()})
    ok(res.status(201))
  })
  api.get('/admin/inquiries',auth,admin,reads,async(_req,res)=>{
    ok(res,await store.inquiries.find({},{projection:{_id:0}}).sort({createdAt:-1}).limit(50).toArray())
  })
  api.post('/auth/register',throttle(12),async(req,res)=>{
    ok(res.status(201),await register(store,req.body))
  })
  api.post('/auth/login',throttle(10),async(req,res)=>{
    const {raw,profile}=await login(store,req.body,settings.sessionMs,settings.jwtKey)
    res.cookie(cookie,raw,{...options,maxAge:settings.sessionMs})
    ok(res,profile)
  })
  api.post('/auth/forgot-password',throttle(5),async(req,res)=>{
      if(settings.recoveryDisabled||(!settings.webhook&&!send))throw new Problem(503,'Password recovery delivery is unavailable')
      await requestReset(store,req.body,settings,send??delivery(settings))
    ok(res.status(202))
  })
  api.post('/auth/reset-password',throttle(10),async(req,res)=>{
    if(settings.recoveryDisabled)throw new Problem(503,'Password recovery delivery is unavailable')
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
  api.get('/admin/users/:id/credential',auth,admin,reads,async(req,res)=>{
    const applicant=found(await store.users.findOne({_id:id.parse(req.params.id),role:'DOCTOR'},
      {projection:{evidence:1}}))
    ok(res,found(applicant.evidence??null))
  })
  api.patch('/auth/avatar',auth,throttle(6),async(req,res)=>{
    const {avatar}=z.strictObject({avatar:png}).parse(req.body)
    const avatarUrl=await hostAvatar(avatar,settings.imgbb)
    found(await store.users.findOneAndUpdate({_id:req.account!._id,version:req.account!.version,accountStatus:'active'},
      {$set:{avatar,...(avatarUrl?{avatarUrl}:{}),updatedAt:new Date()}},{projection:{_id:1}}))
    ok(res)
  })
  api.get('/auth/profile',auth,reads,(req,res)=>{
    const {fullName,phone,bio}=req.account!
    ok(res,{fullName,avatar:req.account!.avatar,avatarUrl:req.account!.avatarUrl,phone:phone??'',bio:bio??''})
  })
  api.patch('/auth/me',auth,async(req,res)=>{
    const data=z.strictObject({fullName:name,...profileFields}).parse(req.body)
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
  api.get('/analytics/operator',auth,requireRole('DOCTOR','CLINIC_OPERATOR'),reads,async(req,res)=>{
    ok(res,await operatorSummary(store,req.account!))
  })
  api.get('/admin/overview',auth,admin,reads,async(_req,res)=>{
    ok(res,{...await adminSummary(store),income:await revenue(store,{})})
  })
  api.get('/admin/applications',auth,admin,async(req,res)=>{
    const pending=await store.users.find({accountStatus:'pending'}).sort({createdAt:1}).limit(100).toArray()
      ok(res,pending.map(u=>({...safe(u),createdAt:u.createdAt})))
  })
  api.patch('/admin/users/:id/status',auth,admin,async(req,res)=>{
    ok(res,await review(store,req.account!._id,id.parse(req.params.id),req.body))
  })
  api.patch('/admin/clinics/:id/status',auth,admin,writes,async(req,res)=>{
    const key=id.parse(req.params.id)
    const {status}=z.strictObject({status:z.enum(['active','suspended'])}).parse(req.body)
    await atomic(store,req.account!,async session=>{
      const clinicRecord=found(await store.clinics.findOne({_id:key},{session}))
      if(clinicRecord.status===status)throw new Problem(409,'Clinic already has this status')
      if(status==='suspended')await lockClinic(store,session,key)
      else{
        const locked=await store.clinics.updateOne({_id:key,status:'suspended'},{$inc:{bookingRevision:1}},{session})
        if(!locked.matchedCount)throw new Problem(409,'Clinic status changed. Refresh and retry.')
      }
      if(status==='suspended'){
        const now=new Date()
        const linked=await store.doctors.findOne({'listing.clinicIds':key},{session})
        const upcoming=await store.appointments.findOne({clinicId:key,state:{$in:['pending','confirmed']},startAt:{$gt:now}},{session})
        if(linked||upcoming)throw new Problem(409,'Remove doctor listings and resolve future bookings before suspending this clinic')
        await store.operators.deleteMany({clinicId:key},{session})
      }
      const updated=await store.clinics.findOneAndUpdate({_id:key,status:clinicRecord.status},
        {$set:{status,updatedAt:new Date()}},{session,returnDocument:'after'})
      found(updated)
    })
    ok(res,{id:key,status})
  })
  api.get('/admin/management',auth,admin,reads,async(_req,res)=>{
    const [clinics,users,assignments]=await Promise.all([
      store.clinics.find({status:{$in:['active','suspended']}},{projection:{_id:1,name:1,address:1,city:1,description:1,status:1,timeZone:1}}).sort({name:1}).limit(100).toArray(),
      store.users.find({role:{$ne:'ADMIN'},accountStatus:{$in:['active','suspended']}},
        {projection:{_id:1,role:1,accountStatus:1,fullName:1,normalizedEmail:1}})
        .sort({fullName:1,_id:1}).limit(100).toArray(),
      store.operators.find({}).limit(2000).toArray()
    ])
    ok(res,{clinics,assignments,users:users.map(u=>({id:u._id,role:u.role,accountStatus:u.accountStatus,fullName:u.fullName,email:u.normalizedEmail}))})
  })
  api.post('/admin/clinics',auth,admin,async(req,res)=>{
    ok(res.status(201),await createClinic(store,req.body))
  })
  api.post('/admin/clinics/:id/operators',auth,admin,writes,async(req,res)=>{
    await assign(store,id.parse(req.params.id),req.body)
    ok(res)
  })
  api.get('/admin/publication-candidates',auth,admin,reads,async(_req,res)=>{
    const profiles=await store.doctors.find({verificationStatus:'verified'}).sort({professionalName:1}).limit(100).toArray()
    const users=await Promise.all(profiles.map(p=>store.users.findOne({_id:p.userId,role:'DOCTOR',accountStatus:'active'},
      {projection:{_id:1,fullName:1,normalizedEmail:1}})))
    ok(res,profiles.flatMap((p,index)=>{
      const u=users[index]
      return u?[{userId:u._id,fullName:u.fullName,email:u.normalizedEmail,profileId:p._id,
        published:!!p.published,department:p.listing?.department??''}]:[]
    }))
  })
  api.get('/admin/publication/:userId',auth,admin,reads,async(req,res)=>{
    const userId=id.parse(req.params.userId)
    const user=found(await store.users.findOne({_id:userId,role:'DOCTOR',accountStatus:'active'}))
    const detail=await inspectDoctorPublication(store,userId)
    const history=await store.publications.find({profileId:detail.profileId}).sort({at:-1}).limit(20).toArray()
    ok(res,{...detail,...await onboarding(store,user),clinicIds:detail.listing?.clinicIds??[],
      department:detail.listing?.department,feeCents:detail.listing?.feeCents,history,decisions:user.decisions??[]})
  })
  api.post('/admin/publication',auth,admin,writes,async(req,res)=>{
    ok(res,await atomic(store,req.account!,session=>publishReviewed(store,req.body,{session,actor:req.account!._id})))
  })
  api.patch('/admin/clinics/:id/operators',auth,admin,writes,async(req,res)=>{
    const {userId}=z.strictObject({userId:id}).parse(req.body)
    const result=await store.operators.deleteOne({clinicId:id.parse(req.params.id),userId})
    if(!result.deletedCount)throw new Problem(404,'Assignment not found')
    ok(res)
  })
  api.patch('/admin/clinics/:id',auth,admin,writes,async(req,res)=>{
    const key=id.parse(req.params.id)
    const data=clinic.pick({name:true,description:true,city:true,address:true,timeZone:true}).required().parse(req.body)
    if(!data.address||!data.description)throw new Problem(400,'Address required')
    await atomic(store,req.account!,async session=>{
      await lockClinic(store,session,key)
      const now=new Date()
      const profiles=await store.doctors.find({'listing.clinicIds':key},{session}).toArray()
      if(profiles.some(p=>p.listing?.slots?.some(s=>s.reservation?.clinicId===key&&s.at>now))||
        await store.appointments.findOne({clinicId:key,state:{$in:['pending','confirmed']},startAt:{$gt:now}},{session}))
        throw new Problem(409,'Resolve open slots and future visits before changing this clinic')
      found(await store.clinics.findOneAndUpdate({_id:key,status:'active'},{$set:{...data,updatedAt:new Date()}},{session}))
    })
    ok(res)
  })
  const patient=requireRole('PATIENT')
  api.post('/payments/:id/refresh',auth,patient,throttle(12),async(req,res)=>{
    ok(res,await reconcile(store,settings,z.string().parse(req.params.id),req.account!._id))
  })
  api.post('/payments/:id',auth,patient,throttle(8),async(req,res)=>{
    const {phone}=z.strictObject({phone:z.string().regex(/^01[0-9]{9}$/)}).parse(req.body)
    ok(res,await initiate(store,settings,id.parse(req.params.id),req.account!._id,phone))
  })
  api.get('/payments',auth,requireRole('ADMIN','PATIENT'),reads,async(req,res)=>{
    ok(res,await history(store,req.account!.role==='ADMIN'?undefined:req.account!._id))
  })
  const doctorOnly=requireRole('DOCTOR')
  api.get('/doctor/onboarding-status',auth,doctorOnly,reads,async(req,res)=>{
    res.set('Cache-Control','private, no-store')
    ok(res,await onboarding(store,req.account!))
  })
  api.patch('/doctor/profile',auth,doctorOnly,writes,async(req,res)=>{
    const {qualifications,years,conditions,...fields}=professional.parse(req.body)
    const userId=req.account!._id
    const p=found(await store.doctors.findOne({userId}))
    const result=await store.doctors.updateOne({_id:p._id,userId,updatedAt:p.updatedAt},
      {$set:{...fields,listing:{...p.listing,qualifications,years,conditions},published:false,
        updatedAt:new Date(Math.max(Date.now(),+p.updatedAt+1))}})
    if(!result.matchedCount)throw new Problem(409,'Profile changed')
    ok(res)
  })
  api.post('/assistant',auth,patient,throttle(10),async(req,res)=>{
    const {message}=z.strictObject({message:z.string().trim().min(3).max(500),consent:z.literal(true)}).parse(req.body)
    if(!settings.assistant){ok(res,{kind:'offline'});return}
    const {departments}=await directory(store,filters.parse({}))
    ok(res,await suggest(settings.assistant,message,departments,assistantSend))
  })
  api.get('/consultations',auth,doctorOnly,reads,async(req,res)=>{
    ok(res,await queue(store,req.account!._id))
  })
  api.patch('/consultations/:id',auth,doctorOnly,writes,async(req,res)=>{
    ok(res,await advance(store,req.account!,id.parse(req.params.id),transition.parse(req.body)))
  })
  api.get('/appointments/:id/notes',auth,patient,reads,async(req,res)=>{
    const visit=found(await store.appointments.findOne({_id:id.parse(req.params.id),patientUserId:req.account!._id,
      state:'confirmed',stage:'completed'},{projection:{clinical:1,specialist:1,startAt:1}}))
    ok(res,{...found(visit.clinical??null),specialist:visit.specialist,startAt:visit.startAt})
  })
  api.post('/appointments',auth,patient,writes,async(req,res)=>{
    const result=await book(store,req.account!,intent.parse(req.body),!!settings.merchant,settings.holdMs)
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















