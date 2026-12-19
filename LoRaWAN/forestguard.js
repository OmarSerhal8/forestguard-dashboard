// Standalone ChirpStack JS codec. No device credentials.
function decodeUplink(input) {
  var b=input && input.bytes
  function err(){return {errors:['Invalid ForestGuard frame']}}
  if (!input || input.fPort!==42 || !Array.isArray(b) || b[0]!==70 || b[1]!==71) return err()
  for(var i=0;i<b.length;i++) if(!Number.isInteger(b[i]) || b[i]<0 || b[i]>255)return err()
  function u(i){return ((b[i]*256+b[i+1])*256+b[i+2])*256+b[i+3]}
  function hex(i,n){return b.slice(i,i+n).map(function(x){return ('0'+x.toString(16)).slice(-2)}).join('')}
  if(b[2]===1 && b.length===14 && b[3]<=1)
    return {data:{project:'ForestGuard',schema:1,type:b[3]?'simulated_alert':'link_test',simulated:true,sequence:b[4]*256+b[5],run_id:u(6),uptime_s:u(10)}}
  if(b[3]!==1 || b[5]>100 || !/[1-9a-f]/.test(hex(6,8)))return err()
  var d={project:'ForestGuard',schema:b[2],eventId:hex(6,8),confidence:b[5]}
  if(b[2]===2 && b.length===14 && b[4]===1){
    d.type='simulated_alert';d.eventSource='SIMULATED';d.simulated=true;return {data:d}
  }
  if(b[2]!==3 || b.length!==35 || b[4]<1 || b[4]>3 || b[14]<1 || b[14]>4 || !u(31) || !/[1-9a-f]/.test(hex(15,16)))return err()
  d.type='CHAINSAW';d.source=['','SIMULATED','WAV replay','Microphone'][b[4]]
  d.status=['','STARTED','ONGOING','ENDED','INTERRUPTED'][b[14]]
  d.incidentId=hex(15,16);d.updatedAt=u(31)
  return {data:d}
}
function Decode(port,bytes){var r=decodeUplink({fPort:port,bytes:bytes});if(r.errors)throw Error(r.errors[0]);return r.data}
if(typeof module!=='undefined')module.exports={decodeUplink,Decode}

