import {releaseExpired,reconcile} from './payments.ts'
import {createApp,log} from './app.ts'
import {config} from './config.ts'
import {connect} from './database.ts'
import {once} from 'node:events'

const settings=config(process.env)
async function start(){
  const db=await connect(settings)
  try{
    const topology=await db.store.client.db('admin').command({hello:1})
    if(!topology.setName&&topology.msg!=='isdbgrid'){
      log('MongoDB replica set or sharded cluster required for scheduling',503)
      throw Error('Transaction-capable database required')
    }
  }catch(error){await db.close();throw error}
  const app=createApp(settings,db.store)
  const server=settings.production?app.listen(settings.port):app.listen(settings.port,'127.0.0.1')
  try{await once(server,'listening')}
  catch(error){log('listen failed',500);await db.close();throw error}
  log('listening',200)
  let releasing=false
  async function expire(){
    if(releasing)return
    releasing=true
    try{await releaseExpired(db.store)}
    catch{log('reservation sweep deferred',503)}
    finally{releasing=false}
  }
  const expiryTimer=setInterval(()=>void expire(),1000)
  void expire()
  let running=false
  async function sweep(){
    if(running)return
    running=true
    try{
      if(settings.merchant){
        const pending=await db.store.appointments.find({'charge.status':'pending',updatedAt:{$lt:new Date(Date.now()-60000)}}).sort({updatedAt:1}).limit(10).toArray()
        for(const a of pending){
          try{await reconcile(db.store,settings,a.charge!.id)}catch{log('payment check deferred',503)}
          await db.store.appointments.updateOne({_id:a._id,'charge.status':'pending'},{$set:{updatedAt:new Date()}})
        }
      }
    }catch{log('reservation sweep deferred',503)}finally{running=false}
  }
  const timer=setInterval(()=>void sweep(),15000)
  void sweep()
  function shutdown(){
    clearInterval(timer)
    clearInterval(expiryTimer)
    server.close(async()=>{await db.close();log('stopped',200)})
    setTimeout(()=>server.closeAllConnections(),10000).unref()
  }
  process.once('SIGINT',shutdown)
  process.once('SIGTERM',shutdown)
}
start().catch(()=>{log('Database initialization failed',503);process.exitCode=1})


