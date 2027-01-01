#pragma once
#include <stdint.h>

// Starboy shell tap regions (looking at front face)
enum TapRegion : uint8_t {
  TAP_TOP = 0,
  TAP_RIGHT = 1,
  TAP_BOTTOM = 2,
  TAP_LEFT = 3,
  TAP_CENTER = 4,
};

// Lightweight SmartElex LSM6DSO (6-axis accel + gyro) I2C driver for XIAO ESP32-C3.
class ImuSensor {
 public:
  bool begin();
  void update(uint32_t now);
  void setAxisConfig(uint8_t flags, uint16_t angleDeg);

  bool ready() const { return ready_; }
  uint8_t axisFlags() const { return axisFlags_; }
  uint16_t axisAngle() const { return axisAngle_; }
  uint8_t addr() const { return addr_; }
  uint8_t whoAmI() const { return who_; }

  // Filtered tilt in [-1.0, +1.0] for gaze tracking
  float tiltX() const { return tiltX_; }
  float tiltY() const { return tiltY_; }
  // Instantaneous jelly slosh impulse in screen space
  float sloshImpulseX() const { return sloshImpX_; }
  float sloshImpulseY() const { return sloshImpY_; }
  uint8_t tapRegion() const { return tapRegion_; }
  uint8_t tapStrength() const { return tapStrength_; }

  // Latest raw physical readings (dps & g)
  float gx() const { return gx_; }
  float gy() const { return gy_; }
  float gz() const { return gz_; }
  float ax() const { return ax_; }
  float ay() const { return ay_; }
  float az() const { return az_; }

  // Event edge flags (cleared on read)
  bool takeShake();
  bool takeTap();
  bool takeDoubleTap();
  bool faceDown() const { return faceDown_; }

 private:
  bool writeReg(uint8_t reg, uint8_t val);
  uint8_t readReg(uint8_t reg);
  bool readRegs(uint8_t reg, uint8_t* buf, uint8_t len);

  bool ready_ = false;
  uint8_t addr_ = 0;
  uint8_t who_ = 0;
  uint32_t lastPollMs_ = 0;
  uint32_t lastShakeMs_ = 0;
  uint32_t faceDownSinceMs_ = 0;

  float gx_ = 0, gy_ = 0, gz_ = 0;
  float ax_ = 0, ay_ = 0, az_ = 1.0f;
  float prevSx_ = 0, prevSy_ = 0, prevAz_ = 0;
  float baseSx_ = 0, baseSy_ = -1.0f, baseAz_ = 0;
  bool baseInit_ = false;
  float peakJx_ = 0, peakJy_ = 0, peakJz_ = 0;
  uint32_t peakAtMs_ = 0;
  float sloshImpX_ = 0, sloshImpY_ = 0;
  float tiltX_ = 0, tiltY_ = 0;
  uint8_t axisFlags_ = 0x00; // 0x00 = mounted Starboy orientation (X=left-15deg, Y=down-15deg, Z=out)
  uint16_t axisAngle_ = 0;
  uint8_t tapRegion_ = TAP_CENTER;
  uint8_t tapStrength_ = 0;
  bool shakeEvent_ = false;
  bool tapEvent_ = false;
  bool doubleTapEvent_ = false;
  bool faceDown_ = false;
};
