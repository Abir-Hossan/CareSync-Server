import {MongoClient} from 'mongodb'

export const stagingClient='https://app-staging.abirhossan.com'
export const stagingApi='https://api-staging.abirhossan.com'
export const stagingDatabase='caresync_staging'
export const stagingUser='caresync_staging'

/** Local validation only. Never connect or echo a connection URI during configuration. */
export function assertStagingTarget(uri:string,database:string){
  try{
    const url=new URL(uri)
    if(database!==stagingDatabase||url.protocol!=='mongodb+srv:'||
      !url.hostname.endsWith('.mongodb.net')||url.port||
      url.pathname!=='/'+stagingDatabase||decodeURIComponent(url.username)!==stagingUser||
      !url.password||url.hash)throw Error()
    const client=new MongoClient(uri)
    if(client.options.dbName!==stagingDatabase||
      client.options.credentials?.username!==stagingUser||
      client.options.credentials?.source!=='admin'||!client.options.tls)throw Error()
  }catch{throw Error('Unapproved staging database target')}
}

/** A strict staging database user must have only readWrite on the approved namespace. */
export function assertStagingIdentity(status:{authInfo?:{authenticatedUsers?:{user:string,db:string}[],authenticatedUserRoles?:{role:string,db:string}[]}}){
  const users=status.authInfo?.authenticatedUsers,roles=status.authInfo?.authenticatedUserRoles
  if(users?.length!==1||users[0].user!==stagingUser||users[0].db!=='admin'||
    roles?.length!==1||roles[0].role!=='readWrite'||roles[0].db!==stagingDatabase)
    throw Error('Unapproved staging database identity')
}

export function assertTransactionTopology(hello:{setName?:string,msg?:string,isWritablePrimary?:boolean,logicalSessionTimeoutMinutes?:number,maxWireVersion?:number}){
  if(typeof hello.logicalSessionTimeoutMinutes!=='number'||hello.logicalSessionTimeoutMinutes<=0||
    typeof hello.maxWireVersion!=='number'||hello.maxWireVersion<8||
    !(hello.msg==='isdbgrid'||(hello.setName&&hello.isWritablePrimary===true)))
    throw Error('Transaction-capable database required')
}
