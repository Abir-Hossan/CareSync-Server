import {currency} from './currency.ts'
import {randomBytes,randomUUID} from 'node:crypto'
import {Router,urlencoded} from 'express'
import {z} from 'zod'
import type {Settings} from './config.ts'
import type {Store} from './database.ts'
import {Problem} from './auth.ts'
export function outcome(data:Record<string,unknown>,id:string,cents:number){
  if(data.tran_id!==id)return 'pending'
  if(data.status==='FAILED')return 'failed'
  if(data.status==='CANCELLED')return 'cancelled'
  if(!['VALID','VALIDATED'].includes(String(data.status))||String(data.risk_level)!=='0'||
    data.currency_type!==currency||!/^\d+(\.\d{1,2})?$/.test(String(data.currency_amount))||
    Number(data.currency_amount)!==cents/100)return 'pending'
  return 'paid'
}
async function gateway(base:string,url:string,body?:URLSearchParams){
  try{
    const r=await fetch(base+url,{method:body?'POST':'GET',body,redirect:'error',signal:AbortSignal.timeout(12000)})
    if(r.ok)return await r.json()
  }catch{/* never log merchant credentials */}
  throw new Problem(502,'Sandbox unavailable')
}
export async function releaseExpired(store:Store,now=new Date(),ref?:string){
  const due={state:'pending' as const,...(ref?{_id:ref}:{}),$or:[{expiresAt:{$lte:now}},{createdAt:{$lte:new Date(+now-600000)}},{startAt:{$lte:now}}]}
  for(const row of await store.appointments.find(due).limit(100).toArray()){
    await store.client.withSession(session=>session.withTransaction(async()=>{
      const a=await store.appointments.findOneAndUpdate({...due,_id:row._id},
        {$set:{state:'cancelled',expiredAt:now,cancelledAt:now,updatedAt:now},$unset:{'charge.url':''}},{session})
      if(!a||a.startAt<=now)return
      await store.doctors.updateOne({_id:a.profileId,userId:a.doctorUserId,'listing.slots.at':{$ne:a.startAt}},
        {$push:{'listing.slots':{at:a.startAt,mode:'in-person',reservation:{slotId:randomUUID(),clinicId:a.clinicId}}}},{session})
    }))
  }
}
export async function reconcile(store:Store,s:Settings,id:string,owner?:string){
  if(!s.merchant||typeof id!=='string'||!/^cs[a-f0-9]{24}$/.test(id))throw new Problem(400,'Invalid callback')
  const a=await store.appointments.findOne({'charge.id':id,...(owner?{patientUserId:owner}:{})})
  if(!a?.charge)throw new Problem(404,'Transaction unavailable')
  if(a.charge.status!=='pending')return a.charge.status
  const sessionKey=a.charge.session
  const query=new URLSearchParams({store_id:s.merchant,store_passwd:s.merchantKey,
    ...(sessionKey?{sessionkey:sessionKey}:{tran_id:id}),format:'json'})
  const response=await gateway(s.sslBase,'/validator/api/merchantTransIDvalidationAPI.php?'+query)
  let data=response
  if(!sessionKey){
    if(!Array.isArray(response?.element))return 'pending'
    const matches=response.element.filter((row:Record<string,unknown>)=>row.tran_id===id)
    if(!matches.length)return 'pending'
    const paid=matches.filter((row:Record<string,unknown>)=>outcome(row,id,a.feeCents)==='paid')
    if(paid.length>1||(!paid.length&&matches.length!==1))return 'pending'
    data=paid[0]??matches[0]
  }
  if(data?.tran_id!==id||(data.value_a&&data.value_a!==a._id))throw new Problem(409,'Payment reference mismatch')
  const verified=outcome(data,id,a.feeCents)
  if(verified==='pending')return verified
  const now=new Date()
  if(a.state==='pending')await releaseExpired(store,now,a._id)
  return store.client.withSession(session=>session.withTransaction(async()=>{
    const currentRow=await store.appointments.findOne({_id:a._id,'charge.id':id},{session})
    if(!currentRow)throw new Problem(409,'Transaction changed')
    if(currentRow.charge?.status!=='pending')return currentRow.charge?.status
    let reclaim=false
    if(currentRow.expiredAt&&verified==='paid'&&+a.startAt>Date.now()){
      const taken=await store.appointments.findOne({startAt:a.startAt,state:{$in:['confirmed','pending']},
        $or:[{doctorUserId:a.doctorUserId},{patientUserId:a.patientUserId}]},{session})
      if(!taken&&await store.clinics.findOne({_id:a.clinicId,status:'active'},{session})&&
        await store.users.findOne({_id:a.doctorUserId,accountStatus:'active'},{session})&&
        await store.users.findOne({_id:a.patientUserId,accountStatus:'active'},{session})){
        const slot={at:a.startAt,mode:'in-person' as const,'reservation.clinicId':a.clinicId}
        const result=await store.doctors.updateOne({_id:a.profileId,userId:a.doctorUserId,published:true,verificationStatus:'verified',
          'listing.slots':{$elemMatch:slot}},{$pull:{'listing.slots':slot}},{session})
        reclaim=!!result.modifiedCount
      }
    }
    const status=currentRow.state==='cancelled'&&verified==='paid'&&!reclaim?'refund_requested':verified
    const changed=await store.appointments.updateOne({_id:a._id,state:currentRow.state,
      feeCents:a.feeCents,'charge.id':id,'charge.status':'pending','charge.session':sessionKey??{$exists:false}},
      {$set:{'charge.status':status,...(status==='paid'?{'charge.paidAt':now,state:'confirmed' as const}:{}),...(status==='refund_requested'?{'charge.paidAt':now,'charge.refundRequestedAt':now}:{}),updatedAt:now},
        $unset:{'charge.url':'',...(reclaim?{cancelledAt:'',cancelledBy:'',expiredAt:''}:{})}},{session})
    if(!changed.modifiedCount){
      const current=await store.appointments.findOne({_id:a._id,'charge.id':id},{session})
      if(!current?.charge||current.charge.status!==status)throw new Problem(409,'Transaction changed')
      return status
    }
    if(status==='paid'&&(currentRow.state==='pending'||reclaim))await store.events.insertOne({_id:id,appointmentId:a._id,
      actorId:a.patientUserId,role:'PATIENT',type:'confirmed',at:now},{session})
    return status
  }))
}
export function payments(store:Store,s:Settings){
  const router=Router()
  router.post('/ipn',urlencoded({extended:false,limit:'16kb'}),async(req,res)=>{
    const transaction=z.string().regex(/^cs[a-f0-9]{24}$/).parse(req.body?.tran_id)
    await reconcile(store,s,transaction)
    res.status(200).json({success:true})
  })
  router.post('/callback/:result',urlencoded({extended:false,limit:'16kb'}),async(req,res)=>{
    if(!['success','cancel','fail'].includes(req.params.result))throw new Problem(400,'Unknown result')
    await reconcile(store,s,req.body?.tran_id)
    res.redirect(303,s.client+'/dashboard/patient')
  })
  return router
}
export async function initiate(store:Store,s:Settings,ref:string,userId:string,phone:string){
  if(!s.merchant)throw new Problem(503,'Sandbox not configured')
  const id='cs'+randomBytes(12).toString('hex')
  const owner={$or:[{expiresAt:{$exists:false}},{expiresAt:{$gt:new Date()}}],_id:ref,patientUserId:userId,state:{$in:['pending' as const,'confirmed' as const]},startAt:{$gt:new Date()}}
  const a=await store.appointments.findOneAndUpdate({...owner,feeCents:{$gt:0},'charge.status':{$nin:['paid','pending']}},
    [{$set:{pastCharges:{$concatArrays:[{$ifNull:['$pastCharges',[]]},{$cond:[{$in:['$charge.status',['failed','cancelled']]},['$charge'],[]]}]},
      charge:{id,status:'pending',created:new Date()}}}],{returnDocument:'after'})
  if(!a){
    const prior=await store.appointments.findOne({...owner,'charge.status':'pending'})
    if(prior?.charge?.url)return {url:prior.charge.url}
    throw new Problem(409,'Payment unavailable')
  }
  const callback=s.origin+'/api/payments/callback/'
  const data=await gateway(s.sslBase,'/gwprocess/v4/api.php',new URLSearchParams({store_id:s.merchant,store_passwd:s.merchantKey,
    tran_id:id,value_a:ref,total_amount:(a.feeCents/100).toFixed(2),currency:currency,success_url:callback+'success',fail_url:callback+'fail',
    cancel_url:callback+'cancel',shipping_method:'NO',product_name:'Booking',product_category:'Service',product_profile:'non-physical-goods',
    cus_name:'Sandbox Customer',cus_email:'sandbox@example.org',cus_add1:'Test address',cus_city:'Dhaka',cus_country:'Bangladesh',cus_phone:phone})).catch(()=>null)
  if(!data)throw new Problem(502,'Checkout status unknown. Check payment history.')
  const url=typeof data?.GatewayPageURL==='string'?URL.parse(data.GatewayPageURL):null
  if(data?.status!=='SUCCESS'||url?.origin!==s.sslBase||!data.sessionkey||typeof data.sessionkey!=='string'){
    if(data.status==='FAILED')await store.appointments.updateOne({'charge.id':id,'charge.status':'pending'},{$set:{'charge.status':'failed'}})
    throw new Problem(502,'Sandbox declined checkout')
  }
  const saved=await store.appointments.updateOne({...owner,'charge.id':id,'charge.status':'pending'},{$set:{'charge.session':data.sessionkey,'charge.url':url.href}})
  if(!saved.modifiedCount)throw new Problem(409,'Check the current payment status')
  return {url:url.href}
}
export async function history(store:Store,userId?:string){
  const scope=userId?{patientUserId:userId}:{}
  const items=await store.appointments.aggregate([
    {$match:{...scope,'charge.id':{$exists:true}}},    {$set:{charge:{$concatArrays:[{$ifNull:['$pastCharges',[]]},['$charge']]}}},
    {$unwind:'$charge'},{$sort:{'charge.created':-1}},
    {$project:{reference:'$_id',transaction:'$charge.id',status:'$charge.status',created:'$charge.created',paidAt:'$charge.paidAt',refundRequestedAt:'$charge.refundRequestedAt',currency:1,feeCents:1}}
  ]).toArray()
  return items
}





