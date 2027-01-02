import type {Appointment,AppointmentEvent} from './appointments.ts'
import {MongoClient,type Db} from 'mongodb'
import type {z} from 'zod'
import type {User,doctor,clinic,membership,session} from './models.ts'
import type {Settings} from './config.ts'
import {assertStagingTarget,assertStagingIdentity,assertTransactionTopology} from './staging.ts'

export function collections(db:Db){
  return {
    client:db.client,
    publications:db.collection<{actor:string,profileId:string,at:Date,expected:Date,clinicIds:string[],department:string,feeCents:number}>('publicationHistory'),
    inquiries:db.collection<{name:string,email:string,subject:string,message:string,createdAt:Date}>('supportInquiries'),
    appointments:db.collection<Appointment>('appointments'),
    events:db.collection<AppointmentEvent>('appointmentEvents'),
    users:db.collection<User>('users'),
    doctors:db.collection<z.infer<typeof doctor>>('doctorProfiles'),
    clinics:db.collection<z.infer<typeof clinic>>('clinics'),
    operators:db.collection<z.infer<typeof membership>>('clinicOperators'),
    sessions:db.collection<z.infer<typeof session>>('sessions')
  }
}
export type Store=ReturnType<typeof collections>

export async function initialize(db:Db){
  await db.command({ping:1})
  const store=collections(db)
  await Promise.all([
    store.publications.createIndex({profileId:1,at:-1}),
    store.inquiries.createIndex({createdAt:1},{expireAfterSeconds:2592000}),
    store.appointments.createIndexes([
      {key:{'charge.id':1},unique:true,sparse:true},
      {key:{patientUserId:1,requestId:1},unique:true},
      {key:{slotId:1},name:"reserved_slot",unique:true,partialFilterExpression:{state:{$in:['pending','confirmed']}}},
      ...['patientUserId','doctorUserId'].flatMap(field=>[
        {key:{[field]:1,startAt:1},name:"reserved_"+field,unique:true,partialFilterExpression:{state:{$in:['pending','confirmed']}}},
        {key:{[field]:1,state:1,startAt:1,_id:1}}
      ])
    ]),
    store.events.createIndex({appointmentId:1,type:1},{unique:true}),
    store.users.createIndexes([
      {key:{googleSubject:1},unique:true,sparse:true},
      {key:{normalizedEmail:1},unique:true},{key:{role:1,accountStatus:1}},
      {key:{accountStatus:1}},{key:{resetHash:1},unique:true,sparse:true},
      {key:{resetExpires:1}},
      {key:{bootstrapAdmin:1},unique:true,partialFilterExpression:{bootstrapAdmin:true}}
    ]),
    store.doctors.createIndex({userId:1},{unique:true}),
    store.doctors.createIndex({published:1,verificationStatus:1,professionalName:1,_id:1}),
    store.operators.createIndex({userId:1,clinicId:1},{unique:true}),
    store.operators.createIndex({clinicId:1}),
    store.sessions.createIndex({userId:1}),
    store.sessions.createIndex({expiresAt:1},{expireAfterSeconds:0})
  ])
  return store
}

// Validate topology and authenticated role before any index creation or cleanup.
export async function initializeConnected(client:MongoClient,settings:Settings){
  const admin=client.db('admin')
  assertTransactionTopology(await admin.command({hello:1},{timeoutMS:4000}))
  if(settings.staging)assertStagingIdentity(await admin.command({connectionStatus:1},{timeoutMS:4000}))
  return initialize(client.db(settings.database))
}

export async function connect(settings:Settings){
  if(settings.staging)assertStagingTarget(settings.uri,settings.database)
  const client=new MongoClient(settings.uri,{...(settings.production?{tls:true}:{}),serverSelectionTimeoutMS:5000,maxPoolSize:20,
    ignoreUndefined:true,writeConcern:{w:'majority'}})
  try {
    await client.connect()
    const store=await initializeConnected(client,settings)
    const ready=async()=>{await client.db(settings.database).command({ping:1},{timeoutMS:1500})}
    const cleanup=setInterval(()=>{
      store.users.updateMany({resetExpires:{$lte:new Date()}},
        {$unset:{resetHash:'',resetExpires:''}}).catch(()=>console.error('Reset cleanup failed'))
    },600000).unref()
    return {store,ready,close:async()=>{clearInterval(cleanup);await client.close()}}
  }catch(error){await client.close();throw error}
}




