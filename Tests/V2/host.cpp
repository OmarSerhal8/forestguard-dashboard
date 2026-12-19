// No serial, GPIO, LMIC or physical EEPROM linked.
#include <cstdio>
#include <cstdlib>
#include <cassert>
#include <string>
#include <EEPROM.h>
FakeEEPROM EEPROM;
#define F(s) s
#define HEX 16
static uint32_t clockms;
uint32_t millis(){return clockms;}
struct Printer {
 std::string data;
 void print(const char *s){data+=s;}
 void print(char c){data+=c;}
 void print(uint8_t n,int){char b[4];sprintf(b,"%X",n);data+=b;}
 void println(const char *s=""){data+=s;data+='\n';}
} Serial;
static bool permit(){return false;}
static void radioStop(){abort();}
static bool radioStart(){abort();return false;}
static bool radioQueue(){abort();return false;}
#include "node.h"
void input(std::string s){for(char c:s)feed(c);}
void expect(std::string s,const char *part){
 Serial.data.clear();input(s);if(Serial.data.find(part)==std::string::npos){
 fprintf(stderr,"FAIL expected %s got %s",part,Serial.data.c_str());abort();}
}
void tests(){
 EEPROM.bytes.fill(255);
 assert(!trusted(1)&&!trusted(0));
 fgNextNonce=0;fgNonceSlot=15;
 for(int i=1;i<=20;i++){assert(fgSaveNonce(i));assert(trusted(i));}
 assert(!trusted(19)&&!trusted(21));
 auto prior=EEPROM.bytes;
 EEPROM.bytes[896+8*3+3]^=1;assert(!trusted(20));
 for(int i=0;i<9;i++){
  EEPROM.bytes=prior;EEPROM.remaining=i;assert(trusted(20));
  try{fgSaveNonce(21);}catch(PowerLoss&){}
  assert(!trusted(21));
 }
 EEPROM.bytes=prior;EEPROM.remaining=-1;EEPROM.dropWrites=true;
 assert(trusted(20)&&!fgSaveNonce(21));EEPROM.dropWrites=false;
 assert(!trusted(65536)&&!fgSaveNonce(65537));
 assert(elapsed(5,UINT32_MAX-5,11)&&!elapsed(5,UINT32_MAX-5,12));
 auto frozen=EEPROM.bytes;
 radio=true;
 expect("HELLO\r\n","SAFE,ForestGuard_Node_V2");
 expect("PING\n","PONG");expect("STATUS\n","QUEUE,0");
 for(auto s:{"START","REAL","ARM,20","REAL ","X","S IM","SIM\rX","A,00","E,xx"})expect(std::string(s)+"\n","SAFE,ERROR");
 expect(std::string(120,'X')+"REAL\n","ERROR");
 expect(std::string("SIM\0REAL\n",9),"ERROR");
 input("S");clockms+=1001;expect("IM\n","ERROR");
 std::string e="E,46470301015F000000000000007D0100112233445566778899AABBCCDDEEFF6553F100\n";
 expect(e,"SAFE,ERROR");expect("SIM\n","SIM,READY");
 expect("REAL\n","SIM,ERROR");
 std::string badid=e;badid.replace(14,16,"0000000000000000");expect(badid,"ERROR");
 expect(e,"SIM,NET_ACK");expect(e,"DUP");
 expect("A,46470301000000000000007F\n","ERROR");
 std::string e2=e;e2[29]='E';expect(e2,"ACCEPTED");
 std::string e3=e;e3[29]='F';expect(e3,"BUSY");
 expect("A,46470301000000000000007D\n","APP_STORED");
 expect("A,46470301000000000000007D\n","ERROR");
 clockms+=300001;Serial.data.clear();tick();assert(Serial.data.find("UNKNOWN")!=std::string::npos);
 expect("STOP\n","SAFE,STOPPED");assert(mode==0&&frozen==EEPROM.bytes);
 puts("PASS nonce chain corruption torn writes exhaustion rollover handshake safety parser queue duplicates lost late invalid receipts STOP");
}
int main(int argc,char**){
 if(argc>1){tests();return 0;}
 int c;
 while((c=getchar())!=EOF){feed(c);if(c=='\n'){fputs(Serial.data.c_str(),stdout);puts(".");fflush(stdout);Serial.data.clear();}}
}


