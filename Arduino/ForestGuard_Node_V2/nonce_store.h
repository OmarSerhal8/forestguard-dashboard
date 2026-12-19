#pragma once
#include <EEPROM.h>

// Sixteen 8-byte journal records in the LAST 128 EEPROM bytes (Uno: 896..1023).
// The next unused DevNonce is committed BEFORE the radio starts a join request.
// A reset starts a fresh OTAA session. Session keys/counters are never reused.
static uint32_t fgNextNonce = 0;
static uint8_t fgNonceSlot = 15;
static uint16_t fgNonceCrc(uint32_t n) {
    uint16_t crc = 0xFFFF;
    for (uint8_t i=0; i<4; ++i) {
        crc ^= (uint8_t)(n >> (8*i));
        for (uint8_t b=0; b<8; ++b)
            crc = (crc & 1) ? (crc >> 1) ^ 0xA001 : crc >> 1;
    }
    return crc;
}
static bool fgLoadNonce() {
    bool found = false;
    const int base = EEPROM.length()-128;
    for (uint8_t s=0; s<16; ++s) {
        const int a = base + s*8;
        if (EEPROM.read(a)!=0x46 || EEPROM.read(a+1)!=0x47) continue;
        uint32_t n=0;
        for (uint8_t i=0; i<4; ++i) n |= (uint32_t)EEPROM.read(a+2+i) << (8*i);
        const uint16_t crc = (uint16_t)EEPROM.read(a+6) | ((uint16_t)EEPROM.read(a+7)<<8);
        if (n>65536UL || crc!=fgNonceCrc(n)) continue;
        if (!found || n>fgNextNonce) { fgNextNonce=n; fgNonceSlot=s; found=true; }
    }
    return found;
}
static bool fgSaveNonce(uint32_t next) {
    if (next<=fgNextNonce || next>65536UL) return false;
    fgNonceSlot=(fgNonceSlot+1)%16;
    const int a=EEPROM.length()-128 + fgNonceSlot*8;
    EEPROM.update(a,0); // invalidate the destination, keep previous records
    for (uint8_t i=0; i<4; ++i) EEPROM.update(a+2+i,(uint8_t)(next>>(8*i)));
    const uint16_t crc=fgNonceCrc(next);
    EEPROM.update(a+6,(uint8_t)crc);
    EEPROM.update(a+7,(uint8_t)(crc>>8));
    EEPROM.update(a+1,0x47);
    EEPROM.update(a,0x46); // commit last
    // Refuse RF if a worn or failing EEPROM did not persist the reservation.
    if (EEPROM.read(a)!=0x46 || EEPROM.read(a+1)!=0x47) return false;
    for (uint8_t i=0; i<4; ++i)
        if (EEPROM.read(a+2+i)!=(uint8_t)(next>>(8*i))) return false;
    if (EEPROM.read(a+6)!=(uint8_t)crc || EEPROM.read(a+7)!=(uint8_t)(crc>>8)) return false;
    fgNextNonce=next;
    return true;
}
