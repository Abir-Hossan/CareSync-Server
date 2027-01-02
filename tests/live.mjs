import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {MongoClient} from 'mongodb'
import {initialize} from '../src/database.ts'

const name='caresync_test'
const tables=['publicationHistory','users','doctorProfiles','clinics','clinicOperators','sessions','supportInquiries','appointments','appointmentEvents']

export function testTarget(env){
  const uri=env.TEST_MONGODB_URI
  if(!uri || env.NODE_ENV==='production' || uri===env.MONGODB_URI ||
    env.MONGODB_DB_NAME?.toLowerCase()===name)throw Error('Dedicated test configuration required')
  let url
  try{url=new URL(uri)}catch{throw Error('Invalid test configuration')}
  const local=url.protocol==='mongodb:' && ['127.0.0.1','localhost'].includes(url.hostname)
  const atlas=url.protocol==='mongodb+srv:' && url.hostname.endsWith('.mongodb.net')
  if((!local&&!atlas)||url.pathname!=='/'+name||url.hash||
    [...url.searchParams.keys()].some(k=>!['retryWrites','w','appName','authSource'].includes(k)))
    throw Error('Only a dedicated caresync_test target is allowed')
  return uri
}

// Read Atlas secrets inside this process only. Never export the development URI to Next.
export function atlasTarget(){
  const file=parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8'))
  if(process.env.NODE_ENV==='production'||file.NODE_ENV==='production')
    throw Error('Atlas tests refused in production')
  const uri=testTarget(file)
  const url=new URL(uri)
  if(url.protocol!=='mongodb+srv:'||url.username!=='caresync_test_runner'||!url.password)
    throw Error('Dedicated Atlas test credentials required')
  return uri
}

export async function fixture(t,{retain=false}={}){
  const uri=process.env.CARESYNC_ATLAS==='1'?atlasTarget():testTarget(process.env)
  let client
  try{
    client=new MongoClient(uri,{serverSelectionTimeoutMS:8000,ignoreUndefined:true})
    if(process.env.CARESYNC_ATLAS==='1'&&!client.options.tls)throw Error('TLS required')
    await client.connect()
  }catch{await client?.close();throw Error('Isolated MongoDB unavailable')}
  const db=client.db(name)
  const owned=new Map()
  const identity=async table=>(await db.listCollections({name:table}).next())?.info?.uuid?.toString('hex')
  t.after(async()=>{
    try{
      if(!retain)for(const [table,id] of [...owned].reverse()){
        if(db.databaseName!==name || !tables.includes(table) || !id || await identity(table)!==id)
          throw Error('Refusing cleanup of unknown collection')
        await db.collection(table).drop()
      }
    }finally{await client.close()}
  })
  if(await db.listCollections().hasNext())throw Error('Test database must be empty')
  for(const table of tables){
    await db.createCollection(table)
    const id=await identity(table)
    if(!id)throw Error('Missing test collection identity')
    owned.set(table,id)
  }
  return {db,uri,store:await initialize(db)}
}
export async function liveStore(t){return (await fixture(t)).store}

