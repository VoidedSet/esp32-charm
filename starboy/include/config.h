#pragma once
#include <stdint.h>
#ifndef ENABLE_IMU
#define ENABLE_IMU 0
#endif
#ifndef ENABLE_BUZZER
#define ENABLE_BUZZER 0
#endif
#ifndef ENABLE_BATTERY_ADC
#define ENABLE_BATTERY_ADC 0
#endif
#ifndef ENABLE_WIFI_SOS
#define ENABLE_WIFI_SOS 0
#endif
#ifndef SOS_TIMEOUT_MS
#define SOS_TIMEOUT_MS 900000UL
#endif
#ifndef PANEL_INVERT
#define PANEL_INVERT 1
#endif
// Optional untracked local configuration supplies credentials and provisioned beacon IDs.
#if __has_include("secrets.h")
#include "secrets.h"
#endif
#ifndef STARBOY_WIFI_SSID
#define STARBOY_WIFI_SSID ""
#define STARBOY_WIFI_PASSWORD ""
#endif
#ifndef STARBOY_SOS_URL
#define STARBOY_SOS_URL ""
#define STARBOY_DEVICE_TOKEN ""
#define STARBOY_TLS_CA ""
#endif
#ifndef STARBOY_BATTERY_PIN
#define STARBOY_BATTERY_PIN -1
#endif
namespace cfg {
constexpr int PIN_SCLK=10, PIN_MOSI=8, PIN_DC=3, PIN_CS=4, PIN_RST=5;
constexpr int PIN_SDA=6, PIN_SCL=7, PIN_BUZZER=2, SCREEN=240;
constexpr int PIN_BATTERY_ADC=STARBOY_BATTERY_PIN;
constexpr uint32_t BEACON_INTERVAL_MS=10000, STILL_MS=120000, BAG_IDLE_MS=15000;
constexpr uint32_t SUSTAINED_MOVE_MS=10000, WIFI_INTERVAL_MS=300000;
}
#if ENABLE_BATTERY_ADC
static_assert(cfg::PIN_BATTERY_ADC==0 || cfg::PIN_BATTERY_ADC==1,
 "Choose a free ADC1 pin GPIO0 or GPIO1, wire the divider explicitly");
#endif
