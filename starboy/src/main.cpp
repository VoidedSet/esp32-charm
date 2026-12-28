#include <Arduino.h>
#include <esp_system.h>
#include "config.h"
#include "Types.h"
#include "DisplayManager.h"
#include "IMUManager.h"
#include "BLEManager.h"
#include "PowerManager.h"
#include "BuzzerManager.h"
#include "WifiSos.h"

namespace {
DisplayManager display;
IMUManager imu;
BLEManager ble;
PowerManager power;
BuzzerManager buzzer;
WifiSos wifi;
Mode mode=Mode::EYES;
Mood mood=Mood::NORMAL;
uint32_t moodAt=0,moodDuration=0,lastFrame=0,lastLog=0;
uint8_t fitness=1;
bool playing=false,ready=false,wasConnected=false;
char title[97]="No track",artist[97]="Connect companion";
char line[128]={};size_t lineLen=0;bool dropping=false;

void react(Mood m,uint32_t now,uint32_t duration) {mood=m;moodAt=now;moodDuration=duration;}
void setMode(Mode m) {mode=m;ble.notify(Event::MODE,(uint8_t)mode);}
void cycleMode() {setMode((Mode)(((uint8_t)mode+1)%3));}
void gesture(Gesture g,uint32_t now) {
 if(g==Gesture::NONE)return;
 power.interact(now);ble.notify(Event::GESTURE,(uint8_t)g);
 switch(g) {
 case Gesture::FRONT_DOUBLE:
  if(mode==Mode::SPOTIFY) {ble.notify(Event::MEDIA,1);}
  else cycleMode();
  break;
 case Gesture::PAT:react(Mood::HAPPY_PAT,now,2400);buzzer.chirp(now);break;
 case Gesture::LEFT:if(mode==Mode::SPOTIFY)ble.notify(Event::MEDIA,3);break;
 case Gesture::RIGHT:if(mode==Mode::SPOTIFY)ble.notify(Event::MEDIA,2);break;
 case Gesture::SHAKE:react(Mood::DIZZY_SHAKE,now,4000);break;
 case Gesture::CALM:react(Mood::CALM_BREATHE,now,30000);break;
 default:break;
 }
}
void command(const Command& c,uint32_t now) {
 switch(c.op) {
 case 1:if(c.len==1 && c.data[0]<=2)fitness=c.data[0];break;
 case 2:if(c.len==1 && c.data[0]<=(uint8_t)Mood::SLEEPY)react((Mood)c.data[0],now,10000);break;
 case 3: {
  const size_t length=min((size_t)c.len,sizeof(c.data));
  size_t split=0;while(split<length && c.data[split]!='\n')++split;
  size_t n=min(split,sizeof(title)-1);memcpy(title,c.data,n);title[n]=0;
  const size_t start=split<length?split+1:length;
  n=min(length-start,sizeof(artist)-1);memcpy(artist,c.data+start,n);artist[n]=0;
  break;
 }
 case 4:if(c.len==5 && c.data[4]<=1) {
  uint32_t timeout=(uint32_t)c.data[0]|((uint32_t)c.data[1]<<8)|((uint32_t)c.data[2]<<16)|((uint32_t)c.data[3]<<24);
  power.configure(timeout,c.data[4]);
 }break;
 case 5:if(c.len==1 && c.data[0]<=1)playing=c.data[0];break;
 case 6:if(c.len==1 && c.data[0]<=2)setMode((Mode)c.data[0]);break;
 default:break;
 }
}
void serialCommand(const char* text,uint32_t now) {
 if(!strcmp(text,"help")) {
  Serial.println("tap_z tap_y tap_x+ tap_x- shake calm fidget move still face_up face_down");
  Serial.println("fit_0 fit_1 fit_2 next_mode eyes spotify map play pause sos_on sos_off wake status");
 } else if(!strcmp(text,"status")) {
  Serial.printf("mode=%u mood=%u fitness=%u power=%u connected=%d imu-moving=%d face-up=%d battery=%d free=%u min=%u\n",
   (unsigned)mode,(unsigned)mood,fitness,(unsigned)power.state(),ble.connected(),imu.motion().moving,
   imu.motion().faceUp,power.readBatteryPercent(),ESP.getFreeHeap(),ESP.getMinFreeHeap());
 } else if(strlen(text)==5 && !strncmp(text,"fit_",4) && text[4]>='0' && text[4]<='2') fitness=text[4]-'0';
 else if(!strcmp(text,"next_mode"))cycleMode();
 else if(!strcmp(text,"eyes"))setMode(Mode::EYES);
 else if(!strcmp(text,"spotify"))setMode(Mode::SPOTIFY);
 else if(!strcmp(text,"map"))setMode(Mode::MAP);
 else if(!strcmp(text,"play"))playing=true;
 else if(!strcmp(text,"pause"))playing=false;
 else if(!strcmp(text,"sos_on"))power.forceSos(true);
 else if(!strcmp(text,"sos_off")){power.forceSos(false);power.interact(now);}
 else if(!strcmp(text,"wake")){power.interact(now);react(Mood::NORMAL,now,0);}
 else if(!imu.inject(text,now))Serial.println("Unknown command. Type help");
}
void pollSerial(uint32_t now) {
 for(unsigned budget=0;budget<64 && Serial.available();++budget) {
  char c=Serial.read();
  if(c=='\r')continue;
  if(c=='\n') {
   if(!dropping && lineLen){line[lineLen]=0;serialCommand(line,now);}
   lineLen=0;dropping=false;
  } else if(!dropping && c>=32 && c<=126) {
   if(lineLen<sizeof(line)-1)line[lineLen++]=c;
   else {dropping=true;Serial.println("Command too long");}
  }
 }
}
}
void setup() {
 Serial.begin(115200);Serial.setTxTimeoutMs(0);
 const uint32_t now=millis();
 power.begin(now);buzzer.begin();imu.begin(now);
 // Allocate the full framebuffer before starting the BLE host.
 ready=display.begin();
 if(!ready){Serial.println("Display allocation/init failed; halted");return;}
 ready=ble.begin();
 if(!ready){Serial.println("BLE init failed; halted");return;}
 uint64_t mac=ESP.getEfuseMac();char id[18];
 snprintf(id,sizeof(id),"%04x%08x",(unsigned)(mac>>32),(unsigned)mac);
 wifi.begin(id);
 Serial.println("Starboy ready. Type help. GPIO9, GPIO20 and GPIO21 unused.");
}
void loop() {
 if(!ready){vTaskDelay(pdMS_TO_TICKS(100));return;}
 const uint32_t now=millis();
 pollSerial(now);imu.update(now);buzzer.update(now);ble.update(now);
 const bool connected=ble.connected();
 if(connected && !wasConnected){power.interact(now);react(Mood::HAPPY_PAT,now,1400);}
 wasConnected=connected;
 Command c;for(unsigned i=0;i<4 && ble.takeCommand(c);++i)command(c,now);
 gesture(imu.takeGesture(),now);
 if(moodDuration && now-moodAt>=moodDuration){mood=Mood::NORMAL;moodDuration=0;}
 const PowerState before=power.state();power.update(now,imu.motion(),connected);
 if(before!=power.state()) {
  Serial.printf("Power %u -> %u\n",(unsigned)before,(unsigned)power.state());
  ble.notify(Event::POWER,(uint8_t)power.state());
  setCpuFrequencyMhz(power.state()==PowerState::ACTIVE?160:80);
 }
 display.setPanel(power.panelOn());
 ble.setSos(power.sos());wifi.update(power.sos(),power.readBatteryPercent());
 const Mood visible=now-imu.motion().lastMotionMs>110000 && mood==Mood::NORMAL?Mood::SLEEPY:mood;
 if(power.panelOn() && now-lastFrame>=33){lastFrame=now;display.render(now,mode,visible,fitness,imu.motion(),playing,title,artist);}
 if(now-lastLog>=30000){lastLog=now;serialCommand("status",now);}
 // Yield to radio/idle tasks on every pass without blocking the state machine.
 vTaskDelay(1);
}
