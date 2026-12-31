import {randomUUID,randomBytes} from 'node:crypto'
import {parseEnv} from 'node:util'
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import {fixture} from './live.mjs'
import {createApp} from '../src/app.ts'
import {config} from '../src/config.ts'
import {digest,register,issueSession} from '../src/auth.ts'

export async function pilot(t,port=0,fixturePayments=false){
  const atlas=process.env.CARESYNC_ATLAS==='1'
  if(!atlas&&!process.env.TEST_MONGODB_URI?.startsWith('mongodb://127.0.0.1:'))throw Error('Use loopback')
  if(port&&atlas)throw Error('Browser fixtures require loopback')
  const {store,db}=await fixture(t,{retain:atlas})
  const topology=await db.command({hello:1})
  if(!topology.setName&&topology.msg!=='isdbgrid')throw Error('Replica set required')
  const base='http://127.0.0.1:3350'
  const settings=config({...parseEnv(readFileSync(new URL('../.env.example',import.meta.url),'utf8')),
    ALLOWED_ORIGINS:base,CLIENT_URL:base,NODE_ENV:'test',LOG_LEVEL:'error'})
  const api=createApp(fixturePayments?{...settings,merchant:"fixture",merchantKey:"fixture"}:settings,store).listen(port,'127.0.0.1')
  await once(api,'listening')
  t.after(()=>api.close())
  const call=async(actor,path,method='GET',data)=>{
    const r=await fetch('http://127.0.0.1:'+api.address().port+'/api/'+path,{method,
      headers:{Origin:base,'X-CareSync':'1','Content-Type':'application/json',Cookie:'caresync='+(actor?.raw??'')},
      body:JSON.stringify(data)})
    const json=await r.json()
    return {status:r.status,data:json.data,message:json.message}
  }
  async function account(role){
    const email=randomUUID()+'@example.org',password=randomUUID()+'Aa'
    const {id}=await register(store,{email,password,fullName:'Fixture '+role,role:'PATIENT'})
    await store.users.updateOne({_id:id},{$set:{role}})
    const raw=issueSession(id,settings.jwtKey,600000)
    await store.sessions.insertOne({_id:digest(raw),userId:id,version:0,expiresAt:new Date(Date.now()+600000)})
    return {id,raw,email,password}
  }
  const clinicId=randomUUID()
  await store.clinics.insertOne({_id:clinicId,status:'active',name:'Test Clinic',address:'Fixture Street',timeZone:'America/New_York'})
  async function specialist(){
    const actor=await account('DOCTOR'),profileId=randomUUID()
    await store.doctors.insertOne({_id:profileId,userId:actor.id,professionalName:'Fixture Specialist',verificationStatus:'verified',
      published:true,listing:{modes:['in-person'],clinicIds:[clinicId],feeCents:1250,slots:[]}})
    return {...actor,profileId}
  }
  const doctor=await specialist(),patient=await account('PATIENT')
  const start=Math.ceil(Date.now()/1800000)*1800000+7*86400000
  const time=i=>new Date(start+i*1800000).toISOString()
  return {apiOrigin:"http://127.0.0.1:"+api.address().port,doctor,patient,specialist,account,time,store,call,clinicId,base}
}



