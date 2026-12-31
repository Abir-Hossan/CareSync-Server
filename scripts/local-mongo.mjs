// Persistent, loopback-only development database. Never connects to an external service.
import {spawn} from 'node:child_process'
import {mkdir,realpath,access} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {MongoClient} from 'mongodb'

const port=27018,host='127.0.0.1:'+port,setName='caresyncLocal'
const executable=process.env.MONGOD_PATH
if(!executable)throw Error('Set MONGOD_PATH to the installed mongod executable.')
await access(executable)
const directory=resolve('.local-mongo')
await mkdir(directory,{recursive:true})
const dbPath=await realpath(directory)
if(dbPath.toLowerCase()!==directory.toLowerCase())throw Error('Refusing redirected local database directory')
const probe=createServer().listen(port,'127.0.0.1')
await once(probe,'listening')
await new Promise(r=>probe.close(r))
const child=spawn(executable,['--bind_ip','127.0.0.1','--port',String(port),'--dbpath',dbPath,
  '--replSet',setName,'--logpath',join(dbPath,'mongod.log'),'--logappend'],{windowsHide:true,stdio:'ignore'})
const exited=once(child,'exit')
const stop=()=>{if(child.exitCode===null)child.kill()}
process.once('SIGINT',stop)
process.once('SIGTERM',stop)
const client=new MongoClient('mongodb://'+host+'/?directConnection=true',{serverSelectionTimeoutMS:1000})
try{
  const deadline=Date.now()+40000
  while(true){
    try{await client.connect();break}catch{
      if(Date.now()>deadline||child.exitCode!==null)throw Error('Local MongoDB did not start; inspect .local-mongo/mongod.log')
      await new Promise(r=>setTimeout(r,250))
    }
  }
  const admin=client.db('admin'),opts=await admin.command({getCmdLineOpts:1})
  if(opts.parsed.storage.dbPath!==dbPath||(opts.parsed.replication?.replSetName??opts.parsed.replication?.replSet)!==setName)
    throw Error('Unexpected database identity; refusing initialization')
  try{await admin.command({replSetGetStatus:1})}
  catch(e){if(e.code!==94)throw e;await admin.command({replSetInitiate:{_id:setName,members:[{_id:0,host}]}})}
  while(!(await admin.command({hello:1})).isWritablePrimary){
    if(Date.now()>deadline||child.exitCode!==null)throw Error('Local replica set has no primary')
    await new Promise(r=>setTimeout(r,250))
  }
  console.log('CareSync MongoDB ready: mongodb://'+host+'/?replicaSet='+setName)
  await client.close()
  const [code]=await exited
  if(code!==0&&code!==null)process.exitCode=1
}finally{await client.close();stop()}
