// Keep driver/test diagnostics, including any endpoint information, out of terminal logs.
import {spawnSync} from 'node:child_process'
import {MongoClient} from 'mongodb'
import {atlasTarget} from './live.mjs'

let client
try{
  client=new MongoClient(atlasTarget(),{serverSelectionTimeoutMS:8000})
  if(!client.options.tls||client.db().databaseName!=='caresync_test')throw Error()
  await client.connect()
  const db=client.db()
  const hello=await db.command({hello:1})
  if(!(hello.setName||hello.msg==='isdbgrid')||!hello.logicalSessionTimeoutMinutes)
    throw Error()
  if(await db.listCollections().hasNext()){
    console.error('BLOCKED: dedicated test database must be empty. No cleanup attempted.')
    process.exitCode=1
  }else{
    console.log('PASS: Atlas TLS, session topology and empty test target')
    const env={...process.env,CARESYNC_ATLAS:'1'}
    for(const key of ['MONGODB_URI','TEST_MONGODB_URI','RESET_WEBHOOK_KEY'])delete env[key]
    const run=spawnSync(process.execPath,['--test','--test-concurrency=1','tests/appointments.live.mjs'],
      {env,stdio:'ignore',timeout:180000})
    if(run.status===0)console.log('PASS: Phase 04 scheduling integration (synthetic records retained)')
    else{
      console.error('FAIL: scheduling integration did not complete successfully. Inspect isolated test state privately.')
      process.exitCode=1
    }
  }
}catch{
  console.error('BLOCKED: check test configuration, TLS, connectivity, permissions and transaction topology.')
  process.exitCode=1
}finally{await client?.close()}
