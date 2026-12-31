import {test} from 'node:test'
import {liveStore} from './live.mjs'

test('live MongoDB prerequisite',async t=>{await liveStore(t)})
// Load the same HTTP matrix with a fresh database for each case.
process.env.CARESYNC_LIVE='1'
await import('./auth.mjs')
