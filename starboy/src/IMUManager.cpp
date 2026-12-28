#include "IMUManager.h"
#include "config.h"
#include <Arduino.h>
#include <math.h>
#include <strings.h>
#if ENABLE_IMU
#include <Wire.h>
#endif

namespace {
constexpr uint32_t kDoubleMs = 340;
constexpr uint32_t kQuietMs = 39;
constexpr uint32_t kStillMs = 1500;

float scaled(const uint8_t* p, float scale) {
  return int16_t(p[0] | (p[1] << 8)) * scale;
}

#if ENABLE_IMU
bool readRegs(uint8_t addr, uint8_t reg, uint8_t* buf, size_t count) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0 ||
      Wire.requestFrom(addr, count, true) != count) return false;
  for (size_t i = 0; i < count; ++i) buf[i] = Wire.read();
  return true;
}

bool configure(uint8_t addr, uint8_t id) {
  auto writeReg = [addr](uint8_t reg, uint8_t val) {
    Wire.beginTransmission(addr);
    Wire.write(reg);
    Wire.write(val);
    return Wire.endTransmission() == 0;
  };
  // ST AN4650 (LSM6DS3) and AN5192 (LSM6DSO), single-tap examples.
  // Block updates during a burst, auto-increment, ±2 g at 416/417 Hz,
  // ±245/250 dps at 104 Hz. 9 * FS/32 gives a 0.5625 g slope threshold.
  if (!writeReg(0x12, 0x44) || !writeReg(0x10, 0x60) || !writeReg(0x11, 0x40))
    return false;
  if (id == 0x69) {
    if (!writeReg(0x58, 0x0F)) return false; // DS3 TAP_CFG, latch all axes
  } else {
    // DSO TAP_CFG0..2, latched XYZ, X and Y thresholds, interrupt enable.
    if (!writeReg(0x56, 0x0F) || !writeReg(0x57, 0x09) || !writeReg(0x58, 0x89))
      return false;
  }
  // SHOCK=1 gives 8 samples (19.2 ms). QUIET=3 is the hardware maximum,
  // 12 samples (28.8 ms). Software extends the quiet interval to 39 ms.
  // Route latched singles to the sensor INT1 output for TAP_SRC polling.
  // No MCU interrupt pin is required. Two hits between polls can coalesce.
  return writeReg(0x59, 0x09) && writeReg(0x5A, 0x0D) &&
         writeReg(0x5B, 0x00) && writeReg(0x5E, 0x40);
}
#endif
}

bool IMUManager::begin(uint32_t now) {
  *this = IMUManager{};
  sampleAt_ = motion_.lastMotionMs = now;
  tapAt_ = now - kQuietMs;
  shakeAt_ = now - 1200;
#if ENABLE_IMU
  if (!Wire.begin(cfg::PIN_SDA, cfg::PIN_SCL, 400000)) return false;
  Wire.setTimeOut(10);
  for (uint8_t addr = 0x6A; addr <= 0x6B; ++addr) {
    uint8_t id;
    if (!readRegs(addr, 0x0F, &id, 1) || (id != 0x69 && id != 0x6C)) continue;
    if (!configure(addr, id)) continue;
    address_ = addr;
    return true;
  }
#endif
  return false;
}

void IMUManager::sample(uint32_t now, const uint8_t* raw) {
  Motion& m = motion_;
  const float x = scaled(raw + 6, 0.000061f);
  const float y = scaled(raw + 8, 0.000061f);
  const float z = scaled(raw + 10, 0.000061f);
  const float dx = x - m.ax, dy = y - m.ay, dz = z - m.az;
  const float delta2 = dx*dx + dy*dy + dz*dz;
  const float dt = now - sampleAt_;
  const float alpha = primed_ ? dt / (dt + 130.0f) : 1.0f;
  m.ax += alpha * dx;
  m.ay += alpha * dy;
  m.az += alpha * dz;
  m.gx += alpha * (scaled(raw, 0.00875f) - m.gx);
  m.gy += alpha * (scaled(raw + 2, 0.00875f) - m.gy);
  m.gz += alpha * (scaled(raw + 4, 0.00875f) - m.gz);
  // Assumes +Z normal to the display. Reject free fall and large acceleration.
  const float norm2 = m.ax*m.ax + m.ay*m.ay + m.az*m.az;
  m.faceUp = m.az > 0.65f && norm2 > 0.49f && norm2 < 1.69f;
  m.pupilX = constrain(m.ax * 1.6f, -1.0f, 1.0f);
  m.pupilY = constrain(-m.ay * 1.6f, -1.0f, 1.0f);
  if (!primed_) { primed_ = true; return; }
  const float rotation2 = m.gx*m.gx + m.gy*m.gy + m.gz*m.gz;
  if (delta2 > 0.0144f || rotation2 > 225.0f) {
    m.lastMotionMs = now;
    m.moving = true;
    calmPending_ = true;
  }
  // Require repeated peaks so one impact does not become a shake.
  if (delta2 > 0.64f && now - peakAt_ >= 65 && now - shakeAt_ >= 1200) {
    if (!peaks_ || now - burstAt_ > 480) { burstAt_ = now; peaks_ = 0; }
    peakAt_ = now;
    if (++peaks_ >= 3) {
      peaks_ = 0;
      emit(Gesture::SHAKE, now);
    }
  }
}

void IMUManager::tap(uint32_t now, uint8_t src) {
  if (!(src & 0x40) || now - tapAt_ < kQuietMs || now - shakeAt_ < 450) return;
  tapAt_ = now;
  if (src & 0x01) {
    if (!motion_.faceUp) return;
    if (frontPending_ && now - frontAt_ <= kDoubleMs) emit(Gesture::FRONT_DOUBLE, now);
    else { frontPending_ = true; frontAt_ = now; }
  } else if (src & 0x04) {
    emit((src & 0x08) ? Gesture::LEFT : Gesture::RIGHT, now);
  } else if (src & 0x02) {
    emit(Gesture::PAT, now);
  }
}

void IMUManager::update(uint32_t now) {
#if ENABLE_IMU
  if (address_ && now - sampleAt_ >= 10) {
    uint8_t raw[12], src;
    if (readRegs(address_, 0x22, raw, sizeof(raw))) {
      sample(now, raw);
      if (readRegs(address_, 0x1C, &src, 1)) tap(now, src);
    }
    sampleAt_ = now;
  }
#endif
  if (simulatedMove_) {
    motion_.lastMotionMs = now;
    motion_.moving = true;
  }
  if (!motion_.faceUp) frontPending_ = false;
  if (frontPending_ && now - frontAt_ > kDoubleMs) emit(Gesture::PAT, now);
  const uint32_t still = now - motion_.lastMotionMs;
  if (still >= 300) motion_.moving = false;
  if (calmPending_ && still >= kStillMs && now - shakeAt_ >= 4000 && pending_ == Gesture::NONE)
    emit(Gesture::CALM, now);
}

void IMUManager::emit(Gesture gesture, uint32_t now) {
  pending_ = gesture;
  frontPending_ = false;
  if (gesture == Gesture::SHAKE) shakeAt_ = now;
  if (gesture == Gesture::CALM) {
    motion_.moving = calmPending_ = false;
  } else {
    motion_.lastMotionMs = now;
    motion_.moving = true;
    calmPending_ = gesture == Gesture::SHAKE;
  }
}

Gesture IMUManager::takeGesture() {
  Gesture result = pending_;
  pending_ = Gesture::NONE;
  return result;
}

bool IMUManager::inject(const char* name, uint32_t now) {
  if (!name) return false;
  auto is = [name](const char* key) { return strcasecmp(name, key) == 0; };
  if (is("up") || is("down") || is("face_up") || is("face_down")) {
    motion_.faceUp = is("up") || is("face_up");
    motion_.az = motion_.faceUp ? 1 : -1;
    frontPending_ = false;
  } else if (is("front") || is("double") || is("front_double") || is("tap_z")) {
    if (motion_.faceUp) emit(Gesture::FRONT_DOUBLE, now);
  } else if (is("tap") || is("raw_z")) tap(now, 0x61);
  else if (is("pat") || is("tap_y")) emit(Gesture::PAT, now);
  else if (is("left") || is("tap_x-")) emit(Gesture::LEFT, now);
  else if (is("right") || is("tap_x+")) emit(Gesture::RIGHT, now);
  else if (is("shake")) emit(Gesture::SHAKE, now);
  else if (is("calm") || is("still")) {
    simulatedMove_ = false;
    emit(Gesture::CALM, now);
  } else if (is("move") || is("fidget")) {
    simulatedMove_ = is("move");
    motion_.lastMotionMs = now;
    motion_.moving = calmPending_ = true;
  } else return false;
  return true;
}
