import {z} from 'zod'
import type {Document} from 'mongodb'
import type {Store} from './database.ts'
import {mode,name} from './models.ts'

const text=z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u)
const dollars=z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/).transform(n=>Math.round(Number(n)*100))
export const filters=z.strictObject({
  q:text.optional(),location:text.optional(),department:name.optional(),mode:mode.optional(),
  min:dollars.optional(),max:dollars.optional(),date:z.iso.date().optional(),
  sort:z.enum(['relevance','fee','rating','name']).default('relevance'),
  page:z.string().regex(/^[1-9]\d{0,4}$/).default('1').transform(Number)
}).refine(f=>f.min===undefined||f.max===undefined||f.min<=f.max)

const literal=(s:string)=>new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i')
const pageSize=6

export async function directory(store:Store,f:z.infer<typeof filters>,profileId?:string){
  const now=new Date()
  const match:Document={}
  if(f.department)match.department=f.department
  if(f.mode)match.modes=f.mode
  if(f.min!==undefined||f.max!==undefined){
    match.feeCents={ $gte:f.min??0,$lte:f.max??99999999 }
  }
  if(f.location){
    match.$or=['clinics.city','clinics.address','clinics.name'].map(k=>({[k]:literal(f.location!)}))
    if(f.location.toLowerCase()==='online')match.$or.push({modes:'online'})
  }
  const slotRules:Document[]=[
    {$or:[{$eq:[{$type:'$$this.reservation'},'missing']},
      {$in:['$$this.reservation.clinicId','$clinics._id']}]},
    {$gte:['$$this.at',now]}]
  if(f.mode)slotRules.push({$eq:['$$this.mode',f.mode]})
  if(f.date){
    const day=new Date(f.date)
    slotRules.push({$gte:['$$this.at',day]},{$lt:['$$this.at',new Date(day.getTime()+86400000)]})
    match['slots.0']={$exists:true}
  }
  if(f.q){
    match.$and=[{$or:['professionalName','specialization','conditions','department'].map(k=>({[k]:literal(f.q!)}))}]
  }
  const sort:Document={professionalName:1,_id:1}
  const rank=f.q?{$cond:[{$regexMatch:{input:'$professionalName',regex:literal(f.q)}},1,0]}:0
  const order={fee:{price:1},rating:{rating:-1},name:{},relevance:{rank:-1}}[f.sort]
  // Both reads use the same account guard. Never return a joined user document.
  const [result]=await store.doctors.aggregate([
    {$match:{published:true,verificationStatus:'verified',...(profileId?{_id:profileId}:{})}},
    {$lookup:{from:'users',localField:'userId',foreignField:'_id',as:'eligible',
      pipeline:[{$match:{role:'DOCTOR',accountStatus:'active'}},{$project:{_id:1}}]}},
    {$match:{'eligible.0':{$exists:true}}},
    {$lookup:{from:'clinics',localField:'listing.clinicIds',foreignField:'_id',as:'clinics',
      pipeline:[{$match:{status:'active'}},{$project:{name:1,city:1,address:1}},{$sort:{name:1}}]}},
    {$project:{
      professionalName:1,biography:1,specialization:1,clinics:{$map:{input:'$clinics',as:'c',in:{name:'$$c.name',city:'$$c.city',address:'$$c.address'}}},
      department:'$listing.department',title:'$listing.title',registration:'$listing.registration',
      photo:'$listing.photo',years:'$listing.years',feeCents:'$listing.feeCents',
      conditions:'$listing.conditions',qualifications:'$listing.qualifications',
      modes:{$ifNull:['$listing.modes',[]]},
      slots:{$sortArray:{input:{$map:{input:{$filter:{input:{$ifNull:['$listing.slots',[]]},
        cond:{$and:slotRules}}},in:{at:'$$this.at',mode:'$$this.mode'}}},sortBy:{at:1}}},
      reviews:{$map:{input:{$filter:{input:{$ifNull:['$listing.reviews',[]]},
        cond:{$eq:['$$this.published',true]}}},in:{text:'$$this.text',score:'$$this.score',date:'$$this.date'}}}
    }},
    {$facet:{
      ...(f.sort==='rating'&&!profileId&&f.page===1?{feedback:[
        {$match:match},{$unwind:'$reviews'},{$sort:{'reviews.date':-1,_id:1}},{$limit:5},
        {$project:{_id:0,text:'$reviews.text',score:'$reviews.score',date:'$reviews.date'}}
      ]}:{}),
      departments:[{$match:{department:{$type:'string'},...(f.mode?{modes:f.mode}:{})}},{$group:{_id:'$department'}},{$sort:{_id:1}},{$limit:200}],
      publishedTotal:[...(f.mode?[{$match:{modes:f.mode}}]:[]),{$count:'count'}],
      total:[{$match:match},{$count:'count'}],
      items:[{$match:match},{$set:{rank,price:{$ifNull:['$feeCents',100000000]},
        rating:{$avg:'$reviews.score'},reviewCount:{$size:'$reviews'}}},
        {$sort:{...order,...sort}},{$skip:(f.page-1)*pageSize},{$limit:pageSize},
        {$unset:['rank','price',...(profileId?[]:['reviews','registration','conditions','qualifications','years'])]},
        ...(profileId?[]:[{$set:{slots:{$slice:['$slots',1]}}}])
      ]
    }}
  ],{maxTimeMS:4000}).toArray()
  return {...(result.feedback?{feedback:result.feedback}:{}),items:result.items,total:result.total[0]?.count??0,page:f.page,pageSize,
    publishedTotal:result.publishedTotal[0]?.count??0,departments:result.departments.map((d:{_id:string})=>d._id)}
}

