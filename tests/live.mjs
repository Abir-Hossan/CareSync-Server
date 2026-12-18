import {MongoClient} from 'mongodb'
import {randomUUID} from 'node:crypto'
import {initialize} from '../src/database.ts'

export async function liveStore(t){
  const client=new MongoClient(process.env.TEST_MONGODB_URI||'mongodb://127.0.0.1:27017',
    {serverSelectionTimeoutMS:3000,ignoreUndefined:true})
  try{await client.connect()}catch{await client.close();throw Error('Isolated MongoDB unavailable')}
  const db=client.db('caresync_test_'+randomUUID().replaceAll('-',''))
  t.after(async()=>{try{await db.dropDatabase()}finally{await client.close()}})
  return initialize(db)
}
