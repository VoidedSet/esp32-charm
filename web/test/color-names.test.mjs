import test from 'node:test';
import assert from 'node:assert/strict';
import { nameColor, randomHarmoniousPair } from '../color-names.js';

test('nameColor identifies representative hues and neutrals', () => {
  assert.equal(nameColor([249, 159, 5]), 'tangerine');
  assert.equal(nameColor([122, 18, 255]), 'electric violet');
  assert.equal(nameColor([255, 178, 214]), 'cotton candy');
  assert.equal(nameColor([172, 248, 24]), 'blacklight');
  assert.equal(nameColor([252, 252, 255]), 'snow');
  assert.equal(nameColor([10, 10, 14]), 'obsidian');
});

test('randomHarmoniousPair returns valid RGB triples', () => {
  const { body, pupil } = randomHarmoniousPair(() => 0.37);
  for (const ch of [...body, ...pupil]) {
    assert.ok(Number.isInteger(ch) && ch >= 0 && ch <= 255);
  }
});
