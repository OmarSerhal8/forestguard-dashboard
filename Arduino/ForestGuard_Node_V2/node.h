#pragma once
#include <stdint.h>
#include <string.h>
#include "nonce_store.h"
// V1 circular log: first reservation 1 in slot zero. Require entire surviving chain.
static bool trusted(uint32_t expected){
 fgNextNonce=0;fgNonceSlot=15;
 if(!expected||expected>=65536UL||!fgLoadNonce()||fgNextNonce!=expected)return false;
 for(uint8_t i=0;i<16;i++){
  int a=EEPROM.length()-128+8*i;
  if(i>=expected){for(uint8_t j=0;j<8;j++)if(EEPROM.read(a+j)!=255)return false;continue;}
  uint32_t n=expected-((expected-1-i)%16);
  if(EEPROM.read(a)!=70||EEPROM.read(a+1)!=71)return false;
  for(uint8_t j=0;j<4;j++)if(EEPROM.read(a+2+j)!=(uint8_t)(n>>(8*j)))return false;
  uint16_t crc=fgNonceCrc(n);
  if(EEPROM.read(a+6)!=(uint8_t)crc||EEPROM.read(a+7)!=(crc>>8))return false;
 }
 return true;
}
static bool elapsed(uint32_t now,uint32_t start,uint32_t limit){return (uint32_t)(now-start)>=limit;}
static uint8_t mode,used,joins;
static char line[82];
static uint8_t packet[35],late[8];
static bool bad,busy,waiting,delayed,armed,joined,tx,locked,radio;
static uint32_t first,armTime,since,lateSince,joinTime,txTime,expected;
static int digit(char c){
 if(c>='0'&&c<='9')return c-'0';
 if(c>='a'&&c<='f')return c-'a'+10;
 if(c>='A'&&c<='F')return c-'A'+10;
 return -1;
}
static bool unpack(char *s,uint8_t n){
 if(strlen(s)!=2*n)return false;
 for(uint8_t i=0;i<n;i++){
  int a=digit(s[2*i]),b=digit(s[2*i+1]);
  if(a<0||b<0)return false;
  s[i]=(a<<4)|b;
 }
 return true;
}
static bool nz(const uint8_t *p,uint8_t n){while(n--)if(*p++)return true;return false;}
static bool valid(const uint8_t *p){
 return p[0]==70&&p[1]==71&&p[2]==3&&p[3]==1&&p[4]>=1&&p[4]<=3&&p[5]<=100&&nz(p+6,8)
 &&p[14]>=1&&p[14]<=4&&nz(p+15,16)&&nz(p+31,4);
}
static void hexout(const uint8_t *p,uint8_t n){
 while(n--){uint8_t a=*p++;if(a<16)Serial.print('0');Serial.print(a,HEX);}
}
static void prefix(){Serial.print(mode==0?F("SAFE,"):mode==1?F("SIM,"):F("REAL,"));}
#define SAY(x) do{prefix();Serial.println(F(x));}while(0)
#define ID(x,p) do{prefix();Serial.print(F(x ","));hexout(p,8);Serial.println();}while(0)
#define EVENT(x) ID(x,packet+6)
static bool receipt(const uint8_t *p,uint8_t len){
 if(len!=12||p[0]!=70||p[1]!=71||p[2]!=3||p[3]!=1)return false;
 if(waiting&&!memcmp(p+4,packet+6,8)){waiting=false;EVENT("APP_STORED");return true;}
 if(delayed&&!memcmp(p+4,late,8)){delayed=false;ID("APP_STORED",late);return true;}
 return false;
}
static void cancelAll(){
 if(mode==2){radioStop();locked=true;}
 if(tx)SAY("IN_FLIGHT_UNKNOWN");
 if(busy||waiting)EVENT("UNKNOWN");
 if(delayed)ID("UNKNOWN",late);
 mode=0;armed=tx=waiting=delayed=busy=joined=false;
 memset(packet,0,35);SAY("STOPPED");
}
static void sendMock(){
 prefix();Serial.print(F("FRAME,"));hexout(packet,35);Serial.println();
 EVENT("TX_COMPLETE");EVENT("NET_ACK");busy=false;waiting=true;since=millis();
}
static void acceptFrame(uint8_t *v){
 if(!mode||!valid(v)){SAY("ERROR");return;}
 if(busy||(mode==2&&!joined)){SAY("BUSY");return;}
 if(!memcmp(packet+6,v+6,8)){
  if(memcmp(packet,v,35)){SAY("ERROR");return;}
  EVENT("DUP");if(mode==1)sendMock();return;
 }
 if(delayed&&!memcmp(late,v+6,8)){ID("DUP",late);return;}
 if(waiting){
  if(delayed){SAY("BUSY");return;}
  memcpy(late,packet+6,8);lateSince=since;delayed=true;waiting=false;
 }
 memcpy(packet,v,35);busy=true;since=millis();EVENT("ACCEPTED");
 if(mode==1)sendMock();
 else if(!radioQueue()){EVENT("ERROR");cancelAll();}
}
static void command(){
 bool go=armed;armed=false;
 if(!strcmp(line,"STOP")){cancelAll();return;}
 if(!strcmp(line,"HELLO")){SAY("ForestGuard_Node_V2,2.0");return;}
 if(!strcmp(line,"PING")){SAY("PONG");return;}
 if(!strcmp(line,"STATUS")){
  if(radio){SAY("RADIO_OK");}else SAY("RADIO_FAIL");
  if(busy){SAY("QUEUE,1");}else SAY("QUEUE,0");
  if(joined){SAY("JOINED");}else if(mode==2){SAY("JOINING");}else SAY("NO_JOIN");
  if(waiting)EVENT("WAIT_ACK");
  if(delayed)ID("WAIT_ACK",late);
  return;
 }
 if(!mode&&!strcmp(line,"SIM")){mode=1;SAY("READY");return;}
 if(!mode&&!locked&&radio&&permit()&&!strncmp(line,"ARM,",4)&&strlen(line)>=5&&strlen(line)<=9&&line[4]!='0'){
  expected=0;
  for(uint8_t i=4;line[i];i++){if(digit(line[i])<0||digit(line[i])>9){SAY("ERROR");return;}expected=expected*10+digit(line[i]);}
  if(trusted(expected)){armTime=millis();armed=true;SAY("ARMED");return;}
  SAY("NONCE_FAULT");return;
 }
 if(!mode&&go&&!locked&&permit()&&!elapsed(millis(),armTime,10000)&&!strcmp(line,"REAL")&&trusted(expected)){
  joinTime=millis();mode=2;joins=0;
  if(!radioStart()){mode=0;locked=true;SAY("RADIO_FAIL");}else SAY("JOINING");
  return;
 }
 if(line[0]=='E'&&line[1]==','&&unpack(line+2,35)){acceptFrame((uint8_t*)line+2);return;}
 if(mode==1&&line[0]=='A'&&line[1]==','&&unpack(line+2,12)&&receipt((uint8_t*)line+2,12))return;
 SAY("ERROR");
}
static void tick(){
 uint32_t t=millis();
 if(used&&elapsed(t,first,1000)){bad=true;armed=false;}
 if(waiting&&elapsed(t,since,300000UL)){EVENT("TIMEOUT");EVENT("UNKNOWN");waiting=false;}
 if(delayed&&elapsed(t,lateSince,300000UL)){ID("TIMEOUT",late);ID("UNKNOWN",late);delayed=false;}
 if(mode==2&&(!permit()||(!joined&&elapsed(t,joinTime,600000UL))||(busy&&elapsed(t,since,1800000UL)))){
  SAY("TIMEOUT");cancelAll();
 }
}
static void feed(char c){
 tick();
 if(c=='\n'){
  if(used&&line[used-1]=='\r')used--;
  line[used]=0;
  if(bad||!used||used>80){armed=false;SAY("ERROR");}else command();
  used=0;bad=false;return;
 }
 if(!used)first=millis();
 if(used>=81||(used&&line[used-1]=='\r')||(c!='\r'&&(c<32||c>126))){bad=true;armed=false;return;}
 line[used++]=c;
}
