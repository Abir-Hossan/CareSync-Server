import test from 'node:test'
import assert from 'node:assert/strict'
import {filters} from '../src/directory.ts'
import {listing} from '../src/models.ts'

test('directory rejects unsafe queries and invalid filters',()=>{
  for(const q of [{page:'0'},{page:'1e5'},{role:'ADMIN'},{q:['abc']},{q:{$ne:''}},
    {min:'2',max:'1'},{min:'-1'},{date:'2026-02-30'},{sort:'$where'},{mode:'other'}])
    assert.equal(filters.safeParse(q).success,false)
  assert.equal(filters.parse({min:'10.99'}).min,1099)
})
test('publication rejects private review metadata and invalid availability',()=>{
  for(const item of [{feeCents:-1},{photo:'../photo.png'},{slots:[{at:new Date(),mode:'online'}]},
    {reviews:[{score:5,text:'Test',date:'2026-01-01',published:true,userId:'private'}]}])
    assert.equal(listing.safeParse(item).success,false)
})
