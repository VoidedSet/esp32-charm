#pragma once
#include <Arduino.h>
class WifiSos {
 public:
 void begin(const char* deviceId);
 void update(bool active,int batteryPercent);
 bool busy() const;
 private:
 static void run(void* self);
 char id_[18]={};
 portMUX_TYPE mux_=portMUX_INITIALIZER_UNLOCKED;
 bool active_=false,busy_=false;int battery_=-1;
 TaskHandle_t task_=nullptr;
};
