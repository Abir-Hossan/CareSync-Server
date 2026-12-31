import {spawn} from 'node:child_process'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {MongoClient} from 'mongodb'
const socket=createServer().listen(0,'127.0.0.1')
await once(socket,'listening')
const port=socket.address().port
await new Promise(r=>socket.close(r))
const dir=await mkdtemp(join(tmpdir(),'caresync-regression-'))
const host='127.0.0.1:'+port
const child=spawn(process.env.MONGOD_PATH,['--bind_ip','127.0.0.1','--port',String(port),'--dbpath',dir,'--replSet','csRegression','--logpath',join(dir,'db.log')],{windowsHide:true,stdio:'ignore'})
const db=new MongoClient('mongodb://'+host+'/?directConnection=true',{serverSelectionTimeoutMS:15000})
try{
 await db.connect()
 const admin=db.db('admin')
 const opts=await admin.command({getCmdLineOpts:1})
 if(opts.parsed.storage.dbPath!==dir)throw Error('Unexpected database path')
 await admin.command({replSetInitiate:{_id:'csRegression',members:[{_id:0,host}]}})
 for(let i=0;!(await admin.command({hello:1})).isWritablePrimary;i++){
   if(i>100)throw Error('No primary')
   await new Promise(r=>setTimeout(r,200))
 }
 const env={...process.env,TEST_MONGODB_URI:'mongodb://'+host+'/caresync_test'}
 delete env.CARESYNC_ATLAS
 delete env.NODE_ENV
 const run=spawn(process.execPath,['--test','--test-concurrency=1',...process.argv.slice(2)],{env,windowsHide:true,stdio:'inherit'})
 process.exitCode=(await once(run,'exit'))[0]??1
}finally{await db.close();child.kill()}

