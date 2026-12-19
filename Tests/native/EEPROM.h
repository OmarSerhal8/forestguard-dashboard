#pragma once
#include <array>
#include <cstdint>
#include <stdexcept>
struct PowerLoss {};
class FakeEEPROM {
public:
    std::array<uint8_t,1024> bytes{};
    int remaining=-1;
    bool dropWrites=false;
    int length() const { return 1024; }
    uint8_t read(int a) const { return bytes.at(static_cast<size_t>(a)); }
    void update(int a,uint8_t value) {
        if (remaining==0) throw PowerLoss{};
        if (remaining>0) --remaining;
        if (!dropWrites) bytes.at(static_cast<size_t>(a))=value;
    }
};
extern FakeEEPROM EEPROM;
