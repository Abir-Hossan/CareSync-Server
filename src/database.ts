import type {Appointment,AppointmentEvent} from './appointments.ts'
import {MongoClient,type Db} from 'mongodb'
import type {z} from 'zod'
import type {User,doctor,clinic,membership,session} from './models.ts'
import type {Settings} from './config.ts'

export function collections(db:Db){
  return {
    client:db.client,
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
    store.appointments.createIndexes([
      {key:{patientUserId:1,requestId:1},unique:true},
      {key:{slotId:1},unique:true,partialFilterExpression:{state:'confirmed'}},
      ...['patientUserId','doctorUserId'].flatMap(field=>[
        {key:{[field]:1,startAt:1},unique:true,partialFilterExpression:{state:'confirmed'}},
        {key:{[field]:1,state:1,startAt:1,_id:1}}
      ])
    ]),
    store.events.createIndex({appointmentId:1,type:1},{unique:true}),
    store.users.createIndexes([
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

export async function connect(settings:Settings){
  const client=new MongoClient(settings.uri,{...(settings.production?{tls:true}:{}),serverSelectionTimeoutMS:5000,maxPoolSize:20,
    ignoreUndefined:true,writeConcern:{w:'majority'}})
  try {
    await client.connect()
    const db=client.db(settings.database)
    const store=await initialize(db)
    const cleanup=setInterval(()=>{
      store.users.updateMany({resetExpires:{$lte:new Date()}},
        {$unset:{resetHash:'',resetExpires:''}}).catch(()=>console.error('Reset cleanup failed'))
    },600000).unref()
    return {store,close:async()=>{clearInterval(cleanup);await client.close()}}
  }catch(error){await client.close();throw error}
}
