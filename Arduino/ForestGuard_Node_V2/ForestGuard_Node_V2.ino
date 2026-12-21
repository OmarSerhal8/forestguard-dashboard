#include <SPI.h>
#include <forestguard_lmic.h>
#include <hal/hal.h>
#include "device_secrets.h"
#if !defined(ARDUINO_AVR_UNO) || !defined(CFG_eu868) || !defined(CFG_sx1276_radio)
#error Wrong target
#endif
static_assert(TXCONF_ATTEMPTS==2,"Build only with Tests/V2/build.ps1 and isolated retry cap");
void os_getArtEui(u1_t* p){memcpy_P(p,FG_JOINEUI,8);}
void os_getDevEui(u1_t* p){memcpy_P(p,FG_DEVEUI,8);}
void os_getDevKey(u1_t* p){memcpy_P(p,FG_APPKEY,16);}
const lmic_pinmap lmic_pins={10,LMIC_UNUSED_PIN,9,{2,6,7},0,0,1000000,nullptr};
static bool permit(){return digitalRead(4)==LOW;}
static bool radioStart();
static bool radioQueue();
static void radioStop(){LMIC_shutdown();}
#include "node.h"
static bool radioStart(){
 if(!os_init_ex(&lmic_pins))return false;
 LMIC_reset();LMIC.devNonce=(uint16_t)expected;
 LMIC_setClockError(MAX_CLOCK_ERROR*4UL/1000UL);
 return LMIC_startJoining();
}
static bool radioQueue(){
 return LMIC_setTxData2(42,packet,35,1)==LMIC_ERROR_SUCCESS;
}
// EV_TXSTART is immediately followed by RADIO_TX even after shutdown.
// A preflight fault must not return to that call site.
static void failClosed(){
 LMIC_shutdown();SAY("LOCKED_UNKNOWN");
 for(;;){}
}
void onEvent(ev_t ev){
 switch(ev){
 case EV_TXSTART:
  if(mode!=2||!permit())failClosed();
  if(LMIC.opmode & OP_JOINING){
   if(joined||joins>=3||elapsed(millis(),joinTime,600000UL)||!trusted(expected)
      ||LMIC.devNonce!=(uint16_t)(expected+1)||!fgSaveNonce(expected+1))failClosed();
   expected++;joins++;SAY("JOIN_TX");
  }else{
   if(!joined||!busy)failClosed();
   EVENT("TX_START");
  }
  tx=true;txTime=millis();break;
 case EV_JOIN_TXCOMPLETE:tx=false;if(joins>=3){SAY("JOIN_LIMIT");cancelAll();}break;
 case EV_JOIN_FAILED:SAY("JOIN_FAILED");cancelAll();break;
 case EV_JOINED:
  // Campus demo: start data uplinks at the tested EU868 DR3 (SF9), 14 dBm.
  // Keep OTAA channels, network receive parameters and LMIC duty scheduling.
  tx=false;joined=true;LMIC_setLinkCheckMode(0);LMIC_setAdrMode(0);
  LMIC_setDrTxpow(DR_SF9,14);SAY("JOINED");break;
 case EV_TXCOMPLETE:
  if(!busy||!tx||(LMIC.txrxFlags&TXRX_LENERR)){SAY("ERROR");cancelAll();break;}
  tx=busy=false;waiting=true;since=millis();EVENT("TX_COMPLETE");
  if(LMIC.txrxFlags&TXRX_ACK){EVENT("NET_ACK");}else EVENT("NO_ACK");
  if(LMIC.dataLen && (!(LMIC.txrxFlags&TXRX_PORT)||!LMIC.dataBeg||
     LMIC.dataBeg>sizeof(LMIC.frame)-12||LMIC.frame[LMIC.dataBeg-1]!=43||
     !receipt(LMIC.frame+LMIC.dataBeg,LMIC.dataLen)))SAY("BAD_DOWNLINK");
  break;
 case EV_RESET:case EV_TXCANCELED:SAY("ERROR");cancelAll();break;
 default:break;
 }
}
void setup(){
 Serial.begin(115200);pinMode(4,INPUT_PULLUP);
 pinMode(10,OUTPUT);digitalWrite(10,HIGH);
 pinMode(9,OUTPUT);digitalWrite(9,LOW);delay(1);pinMode(9,INPUT);delay(10);
 SPI.begin();SPI.beginTransaction(SPISettings(1000000,MSBFIRST,SPI_MODE0));
 digitalWrite(10,LOW);SPI.transfer(0x42);radio=SPI.transfer(0)==0x12;
 digitalWrite(10,HIGH);SPI.endTransaction();SAY("ForestGuard_Node_V2,2.0");
}
void loop(){
 tick();
 for(uint8_t i=0;i<16&&Serial.available();i++)feed(Serial.read());
 if(mode==2)os_runloop_once();
}
