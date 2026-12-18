import {createApp,log} from './app.ts'
import {config} from './config.ts'
import {connect} from './database.ts'

const settings=config(process.env)
async function start(){
  const db=await connect(settings)
  const server=createApp(settings,db.store).listen(settings.port,()=>log('listening',200))
  server.on('error',async()=>{log('listen failed',500);process.exitCode=1;await db.close()})
  function shutdown(){
    server.close(async()=>{await db.close();log('stopped',200)})
    setTimeout(()=>server.closeAllConnections(),10000).unref()
  }
  process.once('SIGINT',shutdown)
  process.once('SIGTERM',shutdown)
}
start().catch(()=>{log('Database initialization failed',503);process.exitCode=1})
