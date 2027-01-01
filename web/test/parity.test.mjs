import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COVER_SIZE, RING_W, RING_H, MAP_MAX_BYTES, OP, ST, PKT, EXPR_AUTO, SHAPES,
} from '../protocol.js';
import { COLORWAYS, SHAPE_WEIGHT, PUPILS, EXPRS, RARE_FX } from '../expressions.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const configH = fs.readFileSync(path.join(root, 'firmware/src/config.h'), 'utf8');
const eyesH = fs.readFileSync(path.join(root, 'firmware/src/eyes.h'), 'utf8');
const eyesCpp = fs.readFileSync(path.join(root, 'firmware/src/eyes.cpp'), 'utf8');

function fwConst(src, name) {
  const m = src.match(new RegExp(`(?:constexpr\\s+\\w+\\s+${name}|${name})\\s*=\\s*(0x[0-9a-fA-F]+|\\d+)`));
  assert.ok(m, `Missing firmware constant ${name}`);
  return Number(m[1]);
}

test('protocol constants match firmware/src/config.h and eyes.h', () => {
  assert.equal(COVER_SIZE, fwConst(configH, 'COVER_SIZE'));
  assert.equal(RING_W, fwConst(configH, 'RING_W'));
  assert.equal(RING_H, fwConst(configH, 'RING_H'));
  assert.equal(MAP_MAX_BYTES, fwConst(configH, 'MAP_MAX_BYTES'));
  assert.equal(EXPR_AUTO, fwConst(eyesH, 'EXPR_AUTO'));
  assert.equal(EXPRS.length, fwConst(eyesH, 'EXPR_COUNT'));
  assert.equal(COLORWAYS.length, fwConst(eyesH, 'COLORWAY_COUNT'));
  assert.equal(RARE_FX.length, fwConst(eyesH, 'RARE_COUNT'));

  const opPairs = [
    ['PLAYBACK', 'OP_PLAYBACK'], ['POSE', 'OP_POSE'], ['WAKE', 'OP_WAKE'], ['FX', 'OP_FX'],
    ['MAP_MODE', 'OP_MAP_MODE'],
    ['COVER_BEGIN', 'OP_COVER_BEGIN'], ['COVER_COMMIT', 'OP_COVER_COMMIT'],
    ['RING_BEGIN', 'OP_RING_BEGIN'], ['RING_COMMIT', 'OP_RING_COMMIT'],
    ['MAP_BEGIN', 'OP_MAP_BEGIN'], ['MAP_COMMIT', 'OP_MAP_COMMIT'],
    ['RESET', 'OP_RESET'], ['REROLL', 'OP_REROLL'], ['CLEAR_COVER', 'OP_CLEAR_COVER'],
    ['PAIR_AUTH', 'OP_PAIR_AUTH'], ['PAIR_CODE', 'OP_PAIR_CODE'],
    ['PAIR_RESET', 'OP_PAIR_RESET'], ['FIRST_SETUP_DONE', 'OP_FIRST_SETUP_DONE'],
    ['BEACON_FLAGS', 'OP_BEACON_FLAGS'], ['ROTATION', 'OP_ROTATION'], ['IMU_CFG', 'OP_IMU_CFG'],
  ];
  for (const [jsKey, fwName] of opPairs) assert.equal(OP[jsKey], fwConst(configH, fwName));

  const stPairs = [
    ['COVER_OK', 'ST_COVER_OK'], ['RING_OK', 'ST_RING_OK'], ['MAP_OK', 'ST_MAP_OK'],
    ['COVER_BAD', 'ST_COVER_BAD'], ['RING_BAD', 'ST_RING_BAD'], ['MAP_BAD', 'ST_MAP_BAD'],
    ['MODE', 'ST_MODE'],
    ['PAIR_OK', 'ST_PAIR_OK'], ['PAIR_REQ', 'ST_PAIR_REQ'], ['PAIR_BAD', 'ST_PAIR_BAD'],
  ];
  for (const [jsKey, fwName] of stPairs) assert.equal(ST[jsKey], fwConst(configH, fwName));

  assert.equal(PKT.COVER, fwConst(configH, 'PKT_COVER'));
  assert.equal(PKT.RING, fwConst(configH, 'PKT_RING'));
  assert.equal(PKT.MAP, fwConst(configH, 'PKT_MAP'));
});

test('100 colorways match COLORWAYS[] in firmware/src/eyes.cpp', () => {
  const m = eyesCpp.match(/const Colorway COLORWAYS\[COLORWAY_COUNT\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(m, 'Missing COLORWAYS table in eyes.cpp');
  const rows = [...m[1].matchAll(/\{\s*"([^"]+)",\s*0x([0-9A-Fa-f]+),\s*0x([0-9A-Fa-f]+),\s*0x([0-9A-Fa-f]+),\s*(\d+)\s*\}/g)];
  assert.equal(rows.length, 100);
  assert.equal(COLORWAYS.length, 100);

  const hexRgb = (h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  for (let i = 0; i < 100; i++) {
    const [, name, b, pl, pr, w] = rows[i];
    assert.equal(COLORWAYS[i].name, name, `colorway ${i} name`);
    assert.deepEqual(COLORWAYS[i].body, hexRgb(b.padStart(6, '0')), `colorway ${i} (${name}) body`);
    assert.deepEqual(COLORWAYS[i].pupL, hexRgb(pl.padStart(6, '0')), `colorway ${i} (${name}) pupL`);
    assert.deepEqual(COLORWAYS[i].pupR, hexRgb(pr.padStart(6, '0')), `colorway ${i} (${name}) pupR`);
    assert.equal(COLORWAYS[i].weight, Number(w), `colorway ${i} (${name}) weight`);
  }
});

test('4 shapes and PUPILS[] geometry match firmware/src/eyes.cpp', () => {
  const sm = eyesCpp.match(/SHAPE_NAMES\[4\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(sm);
  const fwShapes = [...sm[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(SHAPES, fwShapes);

  const wm = eyesCpp.match(/SHAPE_WEIGHT\[4\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(wm);
  const fwWeights = wm[1].split(',').map((s) => Number(s.trim()));
  assert.deepEqual(SHAPE_WEIGHT, fwWeights);

  const pm = eyesCpp.match(/const PupilDef PUPILS\[4\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(pm);
  const pRows = [...pm[1].matchAll(/\{\s*([^}]+)\}/g)].map((r) =>
    r[1].split(',').map((s) => s.trim()),
  );
  assert.equal(pRows.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(PUPILS[i].u - parseFloat(pRows[i][0])) < 1e-5);
    assert.ok(Math.abs(PUPILS[i].v - parseFloat(pRows[i][1])) < 1e-5);
    assert.ok(Math.abs(PUPILS[i].rxF - parseFloat(pRows[i][2])) < 1e-5);
    assert.ok(Math.abs(PUPILS[i].ryF - parseFloat(pRows[i][3])) < 1e-5);
    assert.ok(Math.abs(PUPILS[i].tilt - parseFloat(pRows[i][4])) < 1e-5);
    assert.equal(PUPILS[i].round, pRows[i][5] === 'true');
  }
});

test('50 expressions and 20 rare FX names match firmware/src/eyes.cpp', () => {
  const tblMatch = eyesCpp.match(/const ExprDef EXPR\[EXPR_COUNT\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(tblMatch, 'Could not find EXPR table in eyes.cpp');
  const rows = [...tblMatch[1].matchAll(/\{\s*([^}]+)\}/g)].map((m) =>
    m[1].split(',').map((s) => Number(s.trim())),
  );

  const namesMatch = eyesCpp.match(/const char\* const EXPR_NAMES\[EXPR_COUNT\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(namesMatch, 'Could not find EXPR_NAMES in eyes.cpp');
  const names = [...namesMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

  assert.equal(rows.length, 50);
  assert.equal(names.length, 50);
  assert.equal(EXPRS.length, 50);

  const fields = ['gx', 'gy', 'bl', 'pr', 'ix', 'iy', 'bwl', 'bwr', 'bwy'];
  for (let i = 0; i < 50; i++) {
    assert.equal(EXPRS[i].name, names[i], `expr ${i} name mismatch`);
    for (let j = 0; j < fields.length; j++) {
      assert.equal(EXPRS[i][fields[j]], rows[i][j], `expr ${i} (${names[i]}) ${fields[j]}`);
    }
  }

  const rareMatch = eyesCpp.match(/const char\* const RARE_NAMES\[RARE_COUNT\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(rareMatch);
  const rareNames = [...rareMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(RARE_FX.map((r) => r.name), rareNames);
});
