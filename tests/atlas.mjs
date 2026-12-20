import {spawnSync} from 'node:child_process'
import {MongoClient} from 'mongodb'
import {fileURLToPath} from 'node:url'
import {atlasTarget} from './live.mjs'

const client=new MongoClient(atlasTarget(),{serverSelectionTimeoutMS:8000})
try{
  if(!client.options.tls || client.db().databaseName!=='caresync_test')
    throw Error('Unexpected Atlas configuration')
  await client.connect()
  await client.db().command({ping:1})
  console.log('Atlas test connection established with TLS')
}catch(error){
  console.error('Atlas preflight failed',error.syscall==='querySrv'?'SRV lookup failed':'check connectivity and credentials')
  process.exitCode=1
}finally{await client.close()}

if(!process.exitCode){
  const env={...process.env,CARESYNC_ATLAS:'1'}
  for(const key of ['MONGODB_URI','TEST_MONGODB_URI','RESET_WEBHOOK_KEY'])delete env[key]
  for(const [path,files] of [
    ['../',['tests/mongo.integration.mjs','tests/auth.live.mjs','tests/directory.live.mjs']],
    ['../../CareSync-Client/',['tests/identity.live.mjs']]
  ]){
    const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...files],
      {cwd:fileURLToPath(new URL(path,import.meta.url)),env,stdio:'inherit'})
    if(result.status!==0){process.exitCode=1;break}
  }
}
