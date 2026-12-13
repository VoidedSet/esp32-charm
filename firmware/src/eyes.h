#pragma once
#include "config.h"
#include "fb.h"

// Parametric eye pose. Expressions are rows of this table; the engine blends toward them.
struct ExprDef {
  float gx, gy;     // base gaze -1..1
  float lidT;       // top lid, 0 open .. 1 reaches centre
  float lidB;       // flat bottom lid, 0 open .. 1 reaches centre
  float smile;      // curved cheek lid pushing up from below, 0..1
  float tilt;       // top-lid slant: +angry (inner edge low) / -sad (inner edge high)
  float pupil;      // pupil scale
  float sx, sy;     // eye size scale
  uint8_t weight;   // auto-scheduler odds (0 = never picked automatically)
};
constexpr int EXPR_COUNT = 13;
constexpr uint8_t EXPR_AUTO = 255;
extern const ExprDef EXPRS[EXPR_COUNT];
extern const char* const EXPR_NAMES[EXPR_COUNT];

enum Reaction : uint8_t { R_CONNECT, R_DISCONNECT, R_WAKE, R_MUSIC_START, R_MUSIC_STOP };

class EyeEngine {
 public:
  void begin(FrameBuf* fb, const CharmConfig& cfg, uint32_t now);
  void setConfig(const CharmConfig& cfg);
  void pose(uint8_t id, uint32_t holdMs, uint8_t chainId = EXPR_AUTO, uint32_t chainHold = 0);
  void react(Reaction r);
  void poke();                       // counts as interaction (wakes up)
  void update(uint32_t now, float dt);
  void render();
  bool sleeping() const { return asleep_; }

 private:
  struct Pose { float gx, gy, lidT, lidB, smile, tilt, pupil, sx, sy; };
  void drawEye(int ecx, int ecy, bool left, uint16_t body, uint16_t pup, float blink);
  uint8_t pickAuto();

  FrameBuf* fb_ = nullptr;
  CharmConfig cfg_ = {};
  uint16_t cBody_ = 0, cPupL_ = 0, cPupR_ = 0;
  Pose cur_ = {0, 0, 0, 0, 0, 0, 1, 1, 1}, tgt_ = cur_;

  uint32_t now_ = 0;
  // auto expression scheduler
  uint8_t autoId_ = 0; uint32_t autoUntil_ = 0;
  // temporary poses
  uint8_t poseId_ = EXPR_AUTO; uint32_t poseUntil_ = 0;
  uint8_t chainId_ = EXPR_AUTO; uint32_t chainHold_ = 0;
  // blink
  uint32_t nextBlink_ = 0, blinkStart_ = 0; bool blinking_ = false; bool doubleBlink_ = false;
  float blink_ = 0;
  // gaze
  float sacX_ = 0, sacY_ = 0; uint32_t nextSaccade_ = 0;
  // sleep
  uint32_t lastInteract_ = 0; bool asleep_ = false; uint32_t nextPeek_ = 0, peekUntil_ = 0;
  float breathe_ = 0;
};
