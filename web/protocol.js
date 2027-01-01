// BLE protocol v1 — mirrors firmware/src/config.h and docs/PROTOCOL.md
const SUFFIX = '-5b1e-4f6a-9d2c-1a8e0c4b7f00';
export const UUID = {
  service: '7c3a0001' + SUFFIX,
  config: '7c3a0002' + SUFFIX,
  control: '7c3a0003' + SUFFIX,
  data: '7c3a0004' + SUFFIX,
  status: '7c3a0005' + SUFFIX,
  info: '7c3a0006' + SUFFIX,
};

export const COVER_SIZE = 120;
export const COVER_BYTES = COVER_SIZE * COVER_SIZE * 2;
export const RING_W = 1024;
export const RING_H = 24;
export const RING_STRIDE = RING_W / 8;
export const RING_BYTES = RING_STRIDE * RING_H;
export const MAP_MAX_BYTES = 4096;

export const OP = {
  PLAYBACK: 0x01, POSE: 0x02, WAKE: 0x03, FX: 0x04, MAP_MODE: 0x05,
  COVER_BEGIN: 0x10, COVER_COMMIT: 0x11, RING_BEGIN: 0x12, RING_COMMIT: 0x13,
  MAP_BEGIN: 0x14, MAP_COMMIT: 0x15,
  RESET: 0x20, REROLL: 0x21, CLEAR_COVER: 0x30,
  PAIR_AUTH: 0x40, PAIR_CODE: 0x41, PAIR_RESET: 0x42,
  FIRST_SETUP_DONE: 0x43, BEACON_FLAGS: 0x44, ROTATION: 0x45, IMU_CFG: 0x46,
};
export const ST = {
  COVER_OK: 0x01, RING_OK: 0x02, MAP_OK: 0x03,
  COVER_BAD: 0x81, RING_BAD: 0x82, MAP_BAD: 0x83,
  MODE: 0x10,
  PAIR_OK: 0x20, PAIR_REQ: 0x21, PAIR_BAD: 0xA1,
  TAP_REGION: 0x30,
};
export const PKT = { COVER: 1, RING: 2, MAP: 3 };

export const BEACON_COMPANY_ID = 0xFFFF;
export const BEACON_VER = 1;
export const BEACON_FLAG = { LOST: 1, SOS: 2, SETUP: 4 };

export const SHAPES = ['dot', 'circle', 'cat', 'acorn'];
export const EXPR_AUTO = 255;

export function fletcher16(bytes) {
  let s1 = 0, s2 = 0;
  for (let i = 0; i < bytes.length; i++) { s1 = (s1 + bytes[i]) % 255; s2 = (s2 + s1) % 255; }
  return (s2 << 8) | s1;
}

const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)));

export function defaultConfig() {
  return { shape: 1, body: [0xf9, 0x9f, 0x05], pupL: [0x6e, 0x61, 0x23], pupR: [0x6e, 0x61, 0x23], expr: EXPR_AUTO, energy: 1, spin: 22 };
}

export function encodeConfig(c) {
  const u = new Uint8Array(16);
  u[0] = 1; u[1] = c.shape & 3;
  for (let i = 0; i < 3; i++) { u[2 + i] = clamp8(c.body[i]); u[5 + i] = clamp8(c.pupL[i]); u[8 + i] = clamp8(c.pupR[i]); }
  u[11] = c.expr & 255; u[12] = Math.min(2, c.energy | 0); u[13] = clamp8(c.spin);
  return u;
}

export function decodeConfig(u) {
  if (u.length < 14 || u[0] !== 1) return null;
  return {
    shape: u[1], body: [u[2], u[3], u[4]], pupL: [u[5], u[6], u[7]], pupR: [u[8], u[9], u[10]],
    expr: u[11], energy: u[12], spin: u[13],
  };
}

export const ctlPlayback = (playing, [r, g, b], textRgb = null) => (
  textRgb
    ? Uint8Array.of(OP.PLAYBACK, playing ? 1 : 0, clamp8(r), clamp8(g), clamp8(b), clamp8(textRgb[0]), clamp8(textRgb[1]), clamp8(textRgb[2]))
    : Uint8Array.of(OP.PLAYBACK, playing ? 1 : 0, clamp8(r), clamp8(g), clamp8(b))
);
export const ctlPose = (id, holdSec) => Uint8Array.of(OP.POSE, id & 255, Math.min(255, holdSec | 0));
export const ctlFx = (id) => Uint8Array.of(OP.FX, id & 255);
export const ctlMapMode = (active, timeOfDay = 0) => Uint8Array.of(OP.MAP_MODE, active ? 1 : 0, timeOfDay & 3);
export const ctlSimple = (op) => Uint8Array.of(op);
export function ctlCommit(op, len, sum) {
  return Uint8Array.of(op, len & 255, (len >> 8) & 255, sum & 255, (sum >> 8) & 255);
}

export function ctlPairAuth(token8) {
  const out = new Uint8Array(9);
  out[0] = OP.PAIR_AUTH;
  for (let i = 0; i < 8; i++) out[1 + i] = token8[i] & 255;
  return out;
}

export function ctlPairCode(codeStr, token8) {
  const clean = String(codeStr || '').replace(/\D/g, '').padStart(6, '0').slice(0, 6);
  const out = new Uint8Array(15);
  out[0] = OP.PAIR_CODE;
  for (let i = 0; i < 6; i++) out[1 + i] = clean.charCodeAt(i);
  for (let i = 0; i < 8; i++) out[7 + i] = token8[i] & 255;
  return out;
}

export const ctlBeaconFlags = (flags) => Uint8Array.of(OP.BEACON_FLAGS, flags & 255);
export const ctlRotation = (deg) => {
  const d = ((Math.round(deg) % 360) + 360) % 360;
  return Uint8Array.of(OP.ROTATION, d & 255, (d >> 8) & 255);
};
export const ctlImuConfig = (flags, angleDeg = 0) => {
  const d = ((Math.round(angleDeg) % 360) + 360) % 360;
  return Uint8Array.of(OP.IMU_CFG, flags & 0x0f, d & 255, (d >> 8) & 255);
};

export function decodeBeacon(input) {
  const u = input instanceof DataView
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : new Uint8Array(input);
  let off = 0;
  if (u.length >= 12 && u[0] === 0xff && u[1] === 0xff && u[2] === 0x43 && u[3] === 0x48) {
    off = 2;
  } else if (u.length < 10 || u[0] !== 0x43 || u[1] !== 0x48) {
    return null;
  }
  const version = u[off + 2];
  const flags = u[off + 3];
  const idBytes = u.subarray(off + 4, off + 10);
  const charmIdHex = Array.from(idBytes, (b) => b.toString(16).padStart(2, '0')).join(':');
  return {
    version,
    flags,
    lost: Boolean(flags & BEACON_FLAG.LOST),
    sos: Boolean(flags & BEACON_FLAG.SOS),
    setupDone: Boolean(flags & BEACON_FLAG.SETUP),
    charmIdHex,
  };
}

export function dataPacket(type, offset, payload) {
  const p = new Uint8Array(3 + payload.length);
  p[0] = type; p[1] = offset & 255; p[2] = (offset >> 8) & 255;
  p.set(payload, 3);
  return p;
}

// Split a buffer into DATA packets of at most `chunk` payload bytes.
export function* packets(type, bytes, chunk) {
  for (let off = 0; off < bytes.length; off += chunk) {
    yield dataPacket(type, off, bytes.subarray(off, Math.min(bytes.length, off + chunk)));
  }
}
