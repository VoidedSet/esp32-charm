#pragma once
#include "config.h"
#include "fb.h"

struct Colorway {
  const char* name;
  uint32_t body, pupL, pupR;
  uint8_t weight;
};
constexpr int COLORWAY_COUNT = 100;
extern const Colorway COLORWAYS[COLORWAY_COUNT];

enum EyeShape : uint8_t { SHAPE_DOT = 0, SHAPE_CIRCLE, SHAPE_CAT, SHAPE_ACORN };
extern const char* const SHAPE_NAMES[4];
extern const uint8_t SHAPE_WEIGHT[4];

struct PupilDef { float u, v, rxF, ryF, tilt; bool round; };
extern const PupilDef PUPILS[4];

struct ExprDef {
  int8_t gx, gy;
  uint8_t bl, pr, ix, iy;
  int8_t bwl, bwr, bwy;
};
constexpr int EXPR_COUNT = 50;
constexpr int RARE_COUNT = 20;
constexpr uint8_t EXPR_AUTO = 255;
extern const ExprDef EXPR[EXPR_COUNT];
extern const char* const EXPR_NAMES[EXPR_COUNT];
extern const char* const RARE_NAMES[RARE_COUNT];

enum Reaction : uint8_t { R_CONNECT, R_DISCONNECT, R_WAKE, R_MUSIC_START, R_MUSIC_STOP };

enum StarState : uint8_t {
  S_IDLE = 0,
  S_DOZE, S_MICROSLEEP, S_SLEEP, S_DREAMING,
  S_INTRO_WAKEUP,
  S_RARE_RAINBOW, S_RARE_HEARTS, S_RARE_STARS,
  S_RARE_GLITCH, S_RARE_MATRIX, S_RARE_SPIRAL,
  S_RARE_LOADING, S_RARE_ERROR, S_RARE_DERP,
  S_RARE_SMUG, S_RARE_CRY, S_RARE_LAUGH,
  S_RARE_SHOCKED, S_RARE_DEAD, S_RARE_GALAXY,
  S_RARE_HEARTBEAT, S_RARE_FIRE, S_RARE_HYPNO,
  S_RARE_STARFIELD, S_RARE_GLITCH2,
  S_COUNT
};

// Weighted LCG design roll (matches ref's initEyeDesign)
void rollDesign(uint32_t seed, CharmConfig& cfg, uint8_t* outColorway = nullptr);

class EyeEngine {
 public:
  void begin(FrameBuf* fb, const CharmConfig& cfg, uint32_t now, uint32_t seed = 0x57A2B019u);
  void setConfig(const CharmConfig& cfg);
  // Event timestamps must advance while pairing, vinyl or maps own the screen.
  void syncClock(uint32_t now) { now_ = now; }
  void setSeed(uint32_t seed) { eyeSeed_ = seed ? seed : 0xDEADBEEFu; }
  void pose(uint8_t id, uint32_t holdMs, uint8_t chainId = EXPR_AUTO, uint32_t chainHold = 0);
  void triggerRare(uint8_t rareIdx);
  void startIntroWakeup();
  void startWaitingForSetup();
  void setImuTilt(float tx, float ty);
  void addImuImpulse(float ix, float iy);
  void react(Reaction r);
  void poke();
  void update(uint32_t now, float dt);
  void render();
  bool sleeping() const { return curState_ == S_SLEEP || curState_ == S_DREAMING; }
  bool dozing() const { return curState_ == S_DOZE || curState_ == S_MICROSLEEP; }

 private:
  struct EyeState {
    float gx, gy;
    float blinkT, blinkB;
    float pupR;
    float irX, irY;
    float bwL, bwR, bwY;
    float smile;
    float colMix;
    uint16_t colOvr;
    uint8_t fx;
    float fxP;
  };

  void setTarget(uint8_t idx);
  void setState(StarState s);
  void resumeIdle(uint8_t autoExpression);
  void setupRareTarget(StarState s);
  void checkRare();
  void drawEye(float cx, float cy, bool isLeft, float headRot, float breathScale);
  void drawSpecialFX(int cx, int cy);
  void drawFXMatrix();
  void drawFXStarfield();

  FrameBuf* fb_ = nullptr;
  CharmConfig cfg_ = {};
  uint32_t eyeSeed_ = 0x57A2B019u;
  uint16_t cBody_ = 0, cPupL_ = 0, cPupR_ = 0;

  EyeState eye_ = {}, eyeT_ = {};
  float baseGx_ = 0, baseGy_ = 0;

  StarState curState_ = S_IDLE;
  bool waitingForSetup_ = false;
  bool noddedOff_ = false;
  uint32_t now_ = 0;
  uint32_t stateMs_ = 0;
  uint32_t lastInteract_ = 0;
  uint32_t lastBlink_ = 0, nextBlink_ = 3000;
  uint32_t lastSaccade_ = 0, nextSaccade_ = 2000;
  uint32_t idleSubMs_ = 0, nextGazeShift_ = 3500;
  uint32_t lastRareCheck_ = 0;

  bool blinking_ = false;
  uint32_t blinkPhaseMs_ = 0;

  uint8_t poseId_ = EXPR_AUTO;
  uint32_t poseUntil_ = 0;
  uint8_t chainId_ = EXPR_AUTO;
  uint32_t chainHold_ = 0;

  float dozeLevel_ = 0;
  float rarePhase_ = 0;
  float floatT_ = 0;
  float imuGx_ = 0, imuGy_ = 0;
  float sloshX_ = 0, sloshY_ = 0, sloshVx_ = 0, sloshVy_ = 0;
  uint8_t lastRarePick_ = 255;

  // Per-eye FX state set inside drawEye()
  float fxPx_ = 0, fxPy_ = 0, fxRx_ = 0, fxRy_ = 0, fxSide_ = 1;
  uint16_t fxBodyC_ = 0, fxPupC_ = 0;

  // Matrix rain columns
  uint8_t matCol_[20] = {};
  char matChar_[20] = {};
  uint32_t matDropMs_ = 0;
};
