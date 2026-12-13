import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COVER_SIZE, RING_W, RING_H, OP, ST, PKT, EXPR_AUTO,
} from '../protocol.js';
import { EXPRS } from '../expressions.js';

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
  assert.equal(EXPR_AUTO, fwConst(eyesH, 'EXPR_AUTO'));
  assert.equal(EXPRS.length, fwConst(eyesH, 'EXPR_COUNT'));

  const opPairs = [
    ['PLAYBACK', 'OP_PLAYBACK'], ['POSE', 'OP_POSE'], ['WAKE', 'OP_WAKE'],
    ['COVER_BEGIN', 'OP_COVER_BEGIN'], ['COVER_COMMIT', 'OP_COVER_COMMIT'],
    ['RING_BEGIN', 'OP_RING_BEGIN'], ['RING_COMMIT', 'OP_RING_COMMIT'],
    ['RESET', 'OP_RESET'], ['CLEAR_COVER', 'OP_CLEAR_COVER'],
  ];
  for (const [jsKey, fwName] of opPairs) assert.equal(OP[jsKey], fwConst(configH, fwName));

  const stPairs = [
    ['COVER_OK', 'ST_COVER_OK'], ['RING_OK', 'ST_RING_OK'],
    ['COVER_BAD', 'ST_COVER_BAD'], ['RING_BAD', 'ST_RING_BAD'],
    ['MODE', 'ST_MODE'],
  ];
  for (const [jsKey, fwName] of stPairs) assert.equal(ST[jsKey], fwConst(configH, fwName));

  assert.equal(PKT.COVER, fwConst(configH, 'PKT_COVER'));
  assert.equal(PKT.RING, fwConst(configH, 'PKT_RING'));
});

test('web/expressions.js matches EXPRS[] and EXPR_NAMES[] in firmware/src/eyes.cpp', () => {
  const tblMatch = eyesCpp.match(/const ExprDef EXPRS\[EXPR_COUNT\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(tblMatch, 'Could not find EXPRS table in eyes.cpp');
  const rows = [...tblMatch[1].matchAll(/\{\s*([^}]+)\}/g)].map((m) =>
    m[1].split(',').map((s) => parseFloat(s.trim())),
  );

  const namesMatch = eyesCpp.match(/const char\* const EXPR_NAMES\[EXPR_COUNT\]\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(namesMatch, 'Could not find EXPR_NAMES in eyes.cpp');
  const names = [...namesMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

  assert.equal(rows.length, EXPRS.length);
  assert.equal(names.length, EXPRS.length);

  const fields = ['gx', 'gy', 'lidT', 'lidB', 'smile', 'tilt', 'pupil', 'sx', 'sy', 'weight'];
  for (let i = 0; i < EXPRS.length; i++) {
    assert.equal(EXPRS[i].name, names[i], `row ${i} name mismatch`);
    for (let j = 0; j < fields.length; j++) {
      assert.ok(
        Math.abs(EXPRS[i][fields[j]] - rows[i][j]) < 1e-5,
        `row ${i} (${names[i]}) ${fields[j]}: web=${EXPRS[i][fields[j]]} fw=${rows[i][j]}`,
      );
    }
  }
});
