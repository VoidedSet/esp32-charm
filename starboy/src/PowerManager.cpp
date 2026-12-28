#include <Arduino.h>
#include "config.h"
#include "PowerManager.h"
void PowerManager::begin(uint32_t now) {
 lastInteraction_=disconnectAt_=now; timeout_=SOS_TIMEOUT_MS;
#if ENABLE_BATTERY_ADC
 analogReadResolution(12);analogSetPinAttenuation(cfg::PIN_BATTERY_ADC,ADC_11db);
#endif
}
void PowerManager::configure(uint32_t timeout,bool safeZone) {
 timeout_=constrain(timeout,10000UL,86400000UL);safeZone_=safeZone;
}
void PowerManager::interact(uint32_t now) { lastInteraction_=now; }
void PowerManager::update(uint32_t now,const Motion& m,bool connected) {
 if(previouslyConnected_ && !connected) disconnectAt_=now;
 if(connected) { disconnectAt_=now; forced_=false; }
 previouslyConnected_=connected;
 if(m.moving) { if(!motionStarted_){movingSince_=now;motionStarted_=true;} }
 else motionStarted_=false;
 const bool lost=!connected && !safeZone_ && now-disconnectAt_>=timeout_ &&
  motionStarted_ && now-movingSince_>=cfg::SUSTAINED_MOVE_MS;
 if(forced_ || lost) state_=PowerState::SOS_POWER_SAVE;
 else {
  const uint32_t motionAge=now-m.lastMotionMs,interactionAge=now-lastInteraction_;
  if(motionAge>=cfg::STILL_MS && interactionAge>=cfg::STILL_MS) state_=PowerState::DEEP_STANDBY;
  else if(!m.faceUp && interactionAge>=cfg::BAG_IDLE_MS) state_=PowerState::BAG_SMART_SLEEP;
  else state_=PowerState::ACTIVE;
 }
 // The panel has no backlight control. DisplayManager issues panel sleep commands.
 // NimBLE must keep radio scheduling. Do not force light/deep sleep with BLE active.
#if ENABLE_BATTERY_ADC
 if(now-lastAdc_>=250) {
  lastAdc_=now; adcSum_+=analogReadMilliVolts(cfg::PIN_BATTERY_ADC);
  if(++adcSamples_==16) {
   const float volts=2.0f*(adcSum_/16.0f)/1000.0f;
   battery_=constrain((int)((volts-3.3f)*100.0f/0.9f),0,100);
   adcSum_=0;adcSamples_=0;
  }
 }
#endif
}
