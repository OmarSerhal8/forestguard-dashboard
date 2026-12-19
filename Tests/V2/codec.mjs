import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {ledger} from '../../Dashboard/server/deliveries.mjs'
import {readFileSync} from 'node:fs'
import {normalizeUplink} from '../../Dashboard/src/uplink.mjs'
const {decodeUplink}=createRequire(import.meta.url)('../../LoRaWAN/forestguard.js')
const db=ledger(':memory:')
for(const v of JSON.parse(readFileSync('Tests/V2/vectors.json'))){
 const bytes=[...Buffer.from(v.hex,'hex')]
 const decode=(b,port=42)=>decodeUplink({bytes:b,fPort:port})
 assert.equal(decode(bytes).data.schema,v.version)
 assert(decode(bytes,2).errors && decode(bytes.slice(1)).errors)
 for(const [i,val] of [[0,1],[2,99],[3,8],[5,256],...(v.version>1?[[5,101],[4,9]]:[])]){
   const b=bytes.slice();b[i]=val;assert(decode(b).errors)
 }
 const up={deviceInfo:{devEui:'0000000000000001',deviceName:'IoT-G4',applicationName:'IoTCourse-26-27'},rxInfo:[],time:new Date().toISOString(),data:Buffer.from(bytes).toString('base64'),fPort:42}
 if(v.version===3){
   assert.equal(db.accept(up,'SIMULATION')[1].ack,v.ack)
   assert.equal(db.accept(up,'SIMULATION')[1].duplicate,true)
   assert.equal(decode(bytes).data.eventId,v.hex.slice(12,28))
   for(const [i,j] of [[6,14],[14,15],[15,31],[31,35]])assert(decode(bytes.slice().fill(0,i,j)).errors)
 }else if(v.version===2)assert.equal(normalizeUplink(up).eventId,v.hex.slice(12))
 else assert.equal(normalizeUplink(up).type,'link_test')
}
console.log('PASS V1 V2 FG3 codec, invalid frames, 64-bit IDs, backend receipt, idempotence')
