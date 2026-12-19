import {DatabaseSync} from 'node:sqlite'
import {createRequire} from 'node:module'
const {decodeUplink}=createRequire(import.meta.url)('../../LoRaWAN/forestguard.js')
export function ledger(path) {
 const db=new DatabaseSync(path)
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS deliveries(
 transport TEXT,device TEXT,id TEXT,packet TEXT,record TEXT,received TEXT,
 PRIMARY KEY(transport,device,id))`)
 const get=db.prepare('SELECT packet FROM deliveries WHERE transport=? AND device=? AND id=?')
 const insert=db.prepare('INSERT INTO deliveries VALUES (?,?,?,?,?,?)')
 return {
  list(){return db.prepare('SELECT record FROM deliveries ORDER BY rowid DESC LIMIT 500').all().map(r=>JSON.parse(r.record))},
  accept(event,transport) {
   const device=event.deviceInfo?.devEui?.toLowerCase()
   if(!/^[0-9a-f]{16}$/.test(device)||!['SIMULATION','WEBHOOK_UNVERIFIED'].includes(transport)||
     typeof event.data!=='string'||event.data.length!==48)return [422,{}]
   const raw=Buffer.from(event.data,'base64')
   if(raw.toString('base64')!==event.data)return [422,{}]
   const data=decodeUplink({bytes:Array.from(raw),fPort:event.fPort}).data
   if(data?.schema!==3)return [422,{}]
   const key=[transport,device,data.eventId]
   const received=new Date().toISOString()
   db.exec('BEGIN IMMEDIATE')
   let previous
   try{
    previous=get.get(...key)
    if(previous&&previous.packet!==event.data){db.exec('ROLLBACK');return [409,{error:'Payload conflict'}]}
    if(!previous)insert.run(...key,event.data,JSON.stringify({...data,transport,received}),received)
    db.exec('COMMIT')
   }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
   return [200,{transport,duplicate:!!previous,fPort:43,ack:'46470301'+data.eventId}]
  }
 }
}

