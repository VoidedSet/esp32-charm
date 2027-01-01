#include "imu.h"
#include "config.h"
#include "fb.h"
#include <Arduino.h>
#include <Wire.h>
#include <math.h>

bool ImuSensor::writeReg(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(addr_);
  Wire.write(reg);
  Wire.write(val);
  return Wire.endTransmission() == 0;
}

uint8_t ImuSensor::readReg(uint8_t reg) {
  Wire.beginTransmission(addr_);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return 0xFF;
  if (Wire.requestFrom(addr_, (uint8_t)1) != 1) return 0xFF;
  return Wire.read();
}

bool ImuSensor::readRegs(uint8_t reg, uint8_t* buf, uint8_t len) {
  Wire.beginTransmission(addr_);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(addr_, len) != len) return false;
  for (uint8_t i = 0; i < len; i++) buf[i] = Wire.read();
  return true;
}

bool ImuSensor::begin() {
  Wire.begin(PIN_IMU_SDA, PIN_IMU_SCL, 400000);
  Wire.setTimeOut(20);

  for (uint8_t candidate : {0x6B, 0x6A}) {
    Wire.beginTransmission(candidate);
    if (Wire.endTransmission() == 0) {
      addr_ = candidate;
      who_ = readReg(0x0F); // WHO_AM_I: 0x6C = LSM6DSO, 0x6A = LSM6DS3
      // CTRL3_C (0x12): BDU=1, IF_INC=1 | CTRL1_XL (0x10): 416 Hz +/-2g (for tap) | CTRL2_G (0x11): 104 Hz +/-250 dps
      writeReg(0x12, 0x44);
      writeReg(0x10, 0x60);
      writeReg(0x11, 0x40);
      // Hardware single/double tap setup (LSM6DSO)
      writeReg(0x56, 0x4E); // TAP_CFG0: LIR=1, X/Y/Z tap enable
      writeReg(0x58, 0x80); // TAP_CFG2: INTERRUPTS_ENABLE=1
      writeReg(0x59, 0x08); // TAP_THS_6D: ~500 mg threshold
      writeReg(0x5A, 0x7F); // INT_DUR2: shock/quiet/dur for double-tap
      writeReg(0x5B, 0x80); // WAKE_UP_THS: SINGLE_DOUBLE_TAP=1
      writeReg(0x5E, 0x48); // MD1_CFG: route SINGLE_TAP + DOUBLE_TAP to INT1 (active HIGH)
      ready_ = true;
      lastPollMs_ = millis();
      return true;
    }
  }
  ready_ = false;
  return false;
}

void ImuSensor::setAxisConfig(uint8_t flags, uint16_t angleDeg) {
  axisFlags_ = flags & 0x0F;
  axisAngle_ = angleDeg % 360;
}

void ImuSensor::update(uint32_t now) {
  if (!ready_ || (now - lastPollMs_) < 20) return; // 50 Hz
  lastPollMs_ = now;

  uint8_t raw[12];
  if (!readRegs(0x22, raw, 12)) return;

  // Latch-read hardware single/double tap from TAP_SRC (0x1C)
  uint8_t tapSrc = readReg(0x1C);
  if (tapSrc != 0xFF) {
    if (tapSrc & 0x10) doubleTapEvent_ = true;
    else if (tapSrc & 0x20) tapEvent_ = true;
  }

  auto i16 = [&](int idx) -> int16_t {
    return (int16_t)((raw[idx + 1] << 8) | raw[idx]);
  };
  gx_ = i16(0) * 0.00875f;
  gy_ = i16(2) * 0.00875f;
  gz_ = i16(4) * 0.00875f;
  ax_ = i16(6) * 0.000061f;
  ay_ = i16(8) * 0.000061f;
  az_ = i16(10) * 0.000061f;

  // Map physical IMU axes (mounted inside Starboy: +X=left tilted 15deg up, +Y=down tilted 15deg left, +Z=out)
  // to Starboy screen plane (+sx = right, +sy = down).
  auto toScreen = [&](float vx, float vy, float& sx, float& sy) {
    constexpr float c15 = 0.9659258f;
    constexpr float s15 = 0.2588190f;
    float mx = -vx * c15 - vy * s15;
    float my = -vx * s15 + vy * c15;
    if (axisFlags_ & 0x01) { float t = mx; mx = my; my = -t; }
    if (axisFlags_ & 0x02) mx = -mx;
    if (axisFlags_ & 0x04) my = -my;
    if (axisAngle_ != 0) {
      float rad = (float)axisAngle_ * 0.0174532925f;
      float c = cosf(rad), s = sinf(rad);
      float nx = mx * c - my * s;
      float ny = mx * s + my * c;
      mx = nx; my = ny;
    }
    sx = mx; sy = my;
  };

  float sx = 0, sy = 0;
  toScreen(ax_, ay_, sx, sy);
  const float sz = (axisFlags_ & 0x08) ? -az_ : az_;

  if (!baseInit_) {
    baseInit_ = true;
    baseSx_ = sx; baseSy_ = sy; baseAz_ = sz;
    prevSx_ = sx; prevSy_ = sy; prevAz_ = sz;
  }

  // Track slow gravity baseline so upright keychain and flat desk both center at (0, 0)
  baseSx_ = baseSx_ * 0.992f + sx * 0.008f;
  baseSy_ = baseSy_ * 0.992f + sy * 0.008f;
  baseAz_ = baseAz_ * 0.992f + sz * 0.008f;

  // Smooth tilt-to-gaze in [-1, +1]
  // Gravity pulls opposite to normal force: tilting right makes sx negative -> -sx positive (look right)
  const float tx = clampf(-sx * 1.45f, -1.0f, 1.0f);
  const float ty = clampf(-(sz - baseAz_) * 1.45f + (sy - baseSy_) * 1.25f, -1.0f, 1.0f);
  tiltX_ = tiltX_ * 0.78f + tx * 0.22f;
  tiltY_ = tiltY_ * 0.78f + ty * 0.22f;

  // Instantaneous linear jerk + gyro angular velocity for semi-solid jelly slosh
  const float jx = sx - prevSx_;
  const float jy = sy - prevSy_;
  const float jz = sz - prevAz_;
  prevSx_ = sx; prevSy_ = sy; prevAz_ = sz;

  float gsx = 0, gsy = 0;
  toScreen(gx_, gy_, gsx, gsy);
  // Angular velocity around screen Y (gsy) sloshes horizontally; around screen X (gsx) sloshes vertically
  sloshImpX_ = clampf(-jx * 340.0f + gsy * 0.28f, -140.0f, 140.0f);
  sloshImpY_ = clampf(-jy * 340.0f - gsx * 0.28f, -120.0f, 120.0f);

  // Track recent sharp impulse vector for 5-region Starboy tap classification
  const float jMag = fabsf(jx) + fabsf(jy) + fabsf(jz);
  if (jMag > 0.22f || (now - peakAtMs_) > 180) {
    if ((now - peakAtMs_) > 180 || jMag > (fabsf(peakJx_) + fabsf(peakJy_) + fabsf(peakJz_))) {
      peakJx_ = jx; peakJy_ = jy; peakJz_ = jz;
      peakAtMs_ = now;
    }
  }
  if (tapSrc != 0xFF && (tapSrc & 0x30)) {
    const float axJ = fabsf(peakJx_), ayJ = fabsf(peakJy_), azJ = fabsf(peakJz_);
    float mag = sqrtf(peakJx_ * peakJx_ + peakJy_ * peakJy_ + peakJz_ * peakJz_);
    tapStrength_ = (uint8_t)clampf(mag * 60.0f, 1.0f, 255.0f);
    if (axJ < 0.14f && ayJ < 0.14f && azJ >= 0.14f) {
      tapRegion_ = TAP_CENTER;
    } else if (axJ >= ayJ) {
      // Tapping left arm pushes board right (+jx); tapping right arm pushes board left (-jx)
      tapRegion_ = (peakJx_ > 0.0f) ? TAP_LEFT : TAP_RIGHT;
    } else {
      // Tapping top point pushes board down (+jy); tapping bottom pushes board up (-jy)
      tapRegion_ = (peakJy_ > 0.0f) ? TAP_TOP : TAP_BOTTOM;
    }
  }

  // Shake / vigorous motion detection (higher threshold so normal tilting doesn't trigger FX)
  const float gMag = sqrtf(gx_ * gx_ + gy_ * gy_ + gz_ * gz_);
  const float aMag = sqrtf(ax_ * ax_ + ay_ * ay_ + az_ * az_);
  if ((gMag > 380.0f || fabsf(aMag - 1.0f) > 1.65f) && (now - lastShakeMs_) > 2200) {
    lastShakeMs_ = now;
    shakeEvent_ = true;
  }

  // Face-down detection (>2.5s upside-down)
  if (sz < -0.78f) {
    if (!faceDownSinceMs_) faceDownSinceMs_ = now;
    else if ((now - faceDownSinceMs_) > 2500) faceDown_ = true;
  } else {
    faceDownSinceMs_ = 0;
    faceDown_ = false;
  }
}

bool ImuSensor::takeShake() {
  bool s = shakeEvent_;
  shakeEvent_ = false;
  return s;
}

bool ImuSensor::takeTap() {
  bool t = tapEvent_;
  tapEvent_ = false;
  return t;
}

bool ImuSensor::takeDoubleTap() {
  bool t = doubleTapEvent_;
  doubleTapEvent_ = false;
  return t;
}
