import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COVER_BYTES, RING_BYTES, OP, PKT,
  fletcher16, defaultConfig, encodeConfig, decodeConfig,
  ctlPlayback, ctlPose, ctlFx, ctlCommit, dataPacket, packets,
} from '../protocol.js';

test('fletcher16 matches known vectors and full-size buffers', () => {
  assert.equal(fletcher16(new Uint8Array([])), 0x0000);
  assert.equal(fletcher16(new TextEncoder().encode('abcde')), 0xc8f0);
  assert.equal(fletcher16(new TextEncoder().encode('abcdef')), 0x2057);

  const cover = new Uint8Array(COVER_BYTES);
  for (let i = 0; i < cover.length; i++) cover[i] = (i * 37) & 0xff;
  const sum = fletcher16(cover);
  assert.ok(sum >= 0 && sum <= 0xffff);
  // Flipping one byte changes checksum
  cover[12345] ^= 1;
  assert.notEqual(fletcher16(cover), sum);
});

test('config encode/decode round-trips and clamps out-of-range values', () => {
  const def = defaultConfig();
  const wire = encodeConfig(def);
  assert.equal(wire.length, 16);
  assert.equal(wire[0], 1);
  assert.deepEqual(decodeConfig(wire), def);

  const custom = {
    shape: 2,
    body: [300, -10, 128.4],
    pupL: [0, 255, 42],
    pupR: [12, 34, 56],
    expr: 7,
    energy: 99,
    spin: 260,
  };
  const decoded = decodeConfig(encodeConfig(custom));
  assert.deepEqual(decoded, {
    shape: 2,
    body: [255, 0, 128],
    pupL: [0, 255, 42],
    pupR: [12, 34, 56],
    expr: 7,
    energy: 2,
    spin: 255,
  });

  assert.equal(decodeConfig(new Uint8Array(10)), null);
  assert.equal(decodeConfig(new Uint8Array(16)), null); // version 0 rejected
});

test('control and data packets encode little-endian fields and chunk boundaries', () => {
  assert.deepEqual([...ctlPlayback(true, [255, 10, 20])], [OP.PLAYBACK, 1, 255, 10, 20]);
  assert.deepEqual([...ctlPlayback(true, [255, 10, 20], [32, 12, 18])], [OP.PLAYBACK, 1, 255, 10, 20, 32, 12, 18]);
  assert.equal(RING_BYTES, 1024 / 8 * 24);
  assert.deepEqual([...ctlPose(45, 3)], [OP.POSE, 45, 3]);
  assert.deepEqual([...ctlFx(15)], [OP.FX, 15]);
  assert.deepEqual([...ctlCommit(OP.COVER_COMMIT, COVER_BYTES, 0xabcd)], [
    OP.COVER_COMMIT,
    COVER_BYTES & 0xff,
    (COVER_BYTES >> 8) & 0xff,
    0xcd,
    0xab,
  ]);

  const pkt = dataPacket(PKT.RING, 0x0240, Uint8Array.of(1, 2, 3));
  assert.deepEqual([...pkt], [PKT.RING, 0x40, 0x02, 1, 2, 3]);

  const blob = new Uint8Array(RING_BYTES);
  for (let i = 0; i < blob.length; i++) blob[i] = i & 0xff;
  const chunks = [...packets(PKT.RING, blob, 160)];
  assert.equal(chunks.length, Math.ceil(RING_BYTES / 160));
  const reassembled = new Uint8Array(RING_BYTES);
  for (const c of chunks) {
    const off = c[1] | (c[2] << 8);
    reassembled.set(c.subarray(3), off);
  }
  assert.deepEqual(reassembled, blob);
});
