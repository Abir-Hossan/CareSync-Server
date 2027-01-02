import test from 'node:test'
import assert from 'node:assert/strict'
import {outcome} from '../src/payments.ts'

const valid={tran_id:'cs'+'a'.repeat(24),status:'VALID',risk_level:'0',
  currency_type:'USD',currency_amount:'12.50'}
test('accept only an exact validated low-risk payment',()=>{
  assert.equal(outcome(valid,valid.tran_id,1250),'paid')
})
test('reject mismatched transaction identity and amount',()=>{
  assert.equal(outcome(valid,'cs'+'b'.repeat(24),1250),'pending')
  assert.equal(outcome({...valid,currency_amount:'12.49'},valid.tran_id,1250),'pending')
  assert.equal(outcome({...valid,currency_type:'BDT'},valid.tran_id,1250),'pending')
})
test('failed and cancelled provider outcomes remain non-paid',()=>{
  assert.equal(outcome({...valid,status:'FAILED'},valid.tran_id,1250),'failed')
  assert.equal(outcome({...valid,status:'CANCELLED'},valid.tran_id,1250),'cancelled')
})
test('risk or incomplete validation never confirms settlement',()=>{
  assert.equal(outcome({...valid,risk_level:'1'},valid.tran_id,1250),'pending')
  assert.equal(outcome({...valid,status:'PROCESSING'},valid.tran_id,1250),'pending')
})
