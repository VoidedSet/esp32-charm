import test from 'node:test';
import assert from 'node:assert/strict';
import { rasterTileUrl, prefetchBoundedTiles, TILE_SIZE } from '../map.js';

test('map uses key-free tiles and wraps longitude', () => {
  assert.equal(rasterTileUrl(1, 2), 'https://tile.openstreetmap.org/15/1/2.png');
  assert.equal(rasterTileUrl(-1, 2), 'https://tile.openstreetmap.org/15/32767/2.png');
});

test('visible tiles load without environment fetch and retry errors after backoff', t => {
  const images = [];
  const originalImage = globalThis.Image;
  const originalNow = Date.now;
  let now = 100000;
  Date.now = () => now;
  globalThis.Image = class { constructor() { images.push(this); } };
  t.after(() => { globalThis.Image = originalImage; Date.now = originalNow; });
  const load = () => prefetchBoundedTiles(100*TILE_SIZE+128, 100*TILE_SIZE+128,
    100*TILE_SIZE+128, 100*TILE_SIZE+128, 100, 100, 1);
  assert.equal(load().length, 1);
  assert.equal(images.length, 1);
  images[0].onerror();
  assert.equal(load()[0].error, true);
  assert.equal(images.length, 1);
  now += 30001;
  assert.equal(load()[0].error, false);
  assert.equal(images.length, 2);
  images[1].onload();
  assert.equal(load()[0].ready, true);
});
