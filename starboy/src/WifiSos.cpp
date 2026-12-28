#include "WifiSos.h"
#include "config.h"
#if ENABLE_WIFI_SOS
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#endif
void WifiSos::begin(const char* id) {
 strlcpy(id_,id,sizeof(id_));
#if ENABLE_WIFI_SOS
 if(strlen(STARBOY_WIFI_SSID) && strlen(STARBOY_TLS_CA) &&
    strncmp(STARBOY_SOS_URL,"https://",8)==0 && strlen(STARBOY_DEVICE_TOKEN)) {
  if(xTaskCreate(run,"wifi-sos",6144,this,1,&task_)!=pdPASS) Serial.println("wifi task unavailable");
 } else Serial.println("WiFi SOS requires SSID, HTTPS URL, device token and CA certificate");
#endif
}
void WifiSos::update(bool active,int battery) {
 portENTER_CRITICAL(&mux_);active_=active;battery_=battery;portEXIT_CRITICAL(&mux_);
}
bool WifiSos::busy() const {return busy_;}
void WifiSos::run(void* arg) {
#if ENABLE_WIFI_SOS
 auto* self=static_cast<WifiSos*>(arg);
 uint32_t last=millis()-cfg::WIFI_INTERVAL_MS;
 WiFi.persistent(false);WiFi.mode(WIFI_OFF);
 for(;;) {
  portENTER_CRITICAL(&self->mux_);bool active=self->active_;int battery=self->battery_;portEXIT_CRITICAL(&self->mux_);
  if(active && millis()-last>=cfg::WIFI_INTERVAL_MS) {
   last=millis();self->busy_=true;
   WiFi.mode(WIFI_STA);WiFi.scanNetworks(true);
   uint32_t started=millis();int count=WIFI_SCAN_RUNNING;
   while((count=WiFi.scanComplete())==WIFI_SCAN_RUNNING && millis()-started<5000) vTaskDelay(pdMS_TO_TICKS(100));
   bool found=false;for(int i=0;i<count;++i) if(WiFi.SSID(i)==STARBOY_WIFI_SSID) found=true;
   WiFi.scanDelete();
   if(found) {
    WiFi.begin(STARBOY_WIFI_SSID,STARBOY_WIFI_PASSWORD);started=millis();
    while(WiFi.status()!=WL_CONNECTED && millis()-started<8000) vTaskDelay(pdMS_TO_TICKS(100));
    if(WiFi.status()==WL_CONNECTED) {
     configTime(0,0,"pool.ntp.org");started=millis();
     while(time(nullptr)<1700000000 && millis()-started<4000) vTaskDelay(pdMS_TO_TICKS(100));
     portENTER_CRITICAL(&self->mux_);active=self->active_;portEXIT_CRITICAL(&self->mux_);
     if(active && time(nullptr)>=1700000000) {
      char body[192];char bat[8];if(battery<0) strlcpy(bat,"null",sizeof(bat));else snprintf(bat,sizeof(bat),"%d",battery);
      snprintf(body,sizeof(body),"{\"device_id\":\"%s\",\"battery_pct\":%s,\"timestamp\":%lld,\"sos_active\":true}",self->id_,bat,(long long)time(nullptr));
      WiFiClientSecure tls;tls.setCACert(STARBOY_TLS_CA);tls.setHandshakeTimeout(5);
      HTTPClient http;http.setConnectTimeout(4000);http.setTimeout(4000);
      if(http.begin(tls,STARBOY_SOS_URL)) {
       http.addHeader("Content-Type","application/json");http.addHeader("Authorization",String("Bearer ")+STARBOY_DEVICE_TOKEN);
       const int status=http.POST((uint8_t*)body,strlen(body));Serial.printf("SOS uplink HTTP %d\n",status);http.end();
      }
     }
    }
   }
   WiFi.disconnect(true);WiFi.mode(WIFI_OFF);self->busy_=false;
  }
  vTaskDelay(pdMS_TO_TICKS(250));
 }
#else
 (void)arg;
#endif
}
