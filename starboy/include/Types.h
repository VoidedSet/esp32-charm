#pragma once
#include <stdint.h>
enum class Mode:uint8_t {EYES,SPOTIFY,MAP};
enum class Mood:uint8_t {NORMAL,HAPPY_PAT,DIZZY_SHAKE,CALM_BREATHE,SLEEPY};
enum class Gesture:uint8_t {NONE,FRONT_DOUBLE,PAT,LEFT,RIGHT,SHAKE,CALM};
enum class Event:uint8_t {GESTURE=1,MODE=2,MEDIA=3,POWER=4};
enum class PowerState:uint8_t {ACTIVE,BAG_SMART_SLEEP,DEEP_STANDBY,SOS_POWER_SAVE};
struct Motion {
 float ax=0,ay=0,az=1,gx=0,gy=0,gz=0,pupilX=0,pupilY=0;
 bool faceUp=true,moving=false;
 uint32_t lastMotionMs=0;
};
struct Command { uint8_t op=0; uint16_t len=0; uint8_t data[192]={}; };
