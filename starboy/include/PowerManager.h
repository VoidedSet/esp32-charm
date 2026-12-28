#pragma once
#include "Types.h"
class PowerManager {
 public:
 void begin(uint32_t now);
 void update(uint32_t now,const Motion& motion,bool connected);
 void interact(uint32_t now);
 void configure(uint32_t timeout,bool safeZone);
 void forceSos(bool enabled) { forced_=enabled; }
 PowerState state() const {return state_;}
 bool sos() const {return state_==PowerState::SOS_POWER_SAVE;}
 bool panelOn() const {return state_==PowerState::ACTIVE;}
 int readBatteryPercent() const {return battery_;}
 private:
 PowerState state_=PowerState::ACTIVE;
 uint32_t lastInteraction_=0,disconnectAt_=0,movingSince_=0,timeout_=900000,lastAdc_=0;
 bool previouslyConnected_=false,safeZone_=false,forced_=false,motionStarted_=false;
 uint32_t adcSum_=0;uint8_t adcSamples_=0;int battery_=-1;
};
