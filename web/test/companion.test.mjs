import test from 'node:test';
import assert from 'node:assert/strict';
import { CharmBle } from '../ble.js';
import { CharmCloud } from '../supabase.js';
import { OP, ST, PKT, decodeBeacon } from '../protocol.js';

const id = '01:02:03:04:05:06';
const info = [1, 1, 0, 120, 0, 4, 24, 6, 1, 2, 3, 4, 5, 6];
const secret = Array.from({ length: 16 }, (_, i) => i);

test('native bridge connects, pairs, reads private INFO and receives beacons', async t => {
  const events = [];
  let bytes = info;
  globalThis.window = { CharmNative: {
    connect: () => window.__onCharmNativeEvent({ type: 'connected' }),
    readInfoBase64: () => Buffer.from(bytes).toString('base64'),
    writeControlBase64: value => {
      const op = Buffer.from(value, 'base64')[0];
      events.push(op);
      const code = op === OP.PAIR_AUTH ? ST.PAIR_REQ : ST.PAIR_OK;
      window.__onCharmNativeEvent({ type: 'status', bytes: [code, 0, 0, 0] });
    },
    transferBlobBase64(...args) { events.push(args.slice(0, 5)); return true; },
  }};
  t.after(() => { delete globalThis.window; });
  const ble = new CharmBle();
  await ble.connect();
  assert.equal(ble.connected, true);
  assert.equal((await ble.readInfo()).charmIdHex, id);
  assert.equal((await ble.readInfo(true)).claimSecret, null);
  const token = new Uint8Array(8);
  assert.equal((await ble.authenticate(token)).needCode, true);
  assert.equal((await ble.submitPairCode('123456', token)).ok, true);
  bytes = info.concat(secret);
  assert.equal((await ble.readInfo()).claimSecret, null);
  assert.equal((await ble.readInfo(true)).claimSecret, '000102030405060708090a0b0c0d0e0f');
  await ble.sendMapData(new Uint8Array(4096));
  assert.deepEqual(events, [OP.PAIR_AUTH, OP.PAIR_CODE,
    [PKT.MAP, OP.MAP_BEGIN, OP.MAP_COMMIT, ST.MAP_OK, ST.MAP_BAD]]);
  let seen;
  ble.onBeacon = raw => { seen = decodeBeacon(raw); };
  window.__onCharmNativeEvent({ type: 'beacon', bytes: [67, 72, 1, 4, ...info.slice(8)] });
  assert.equal(seen.charmIdHex, id);
  bytes = [];
  await assert.rejects(ble.readInfo(), /Could not read/);
});

test('web GATT reads respect byte offsets and legacy INFO', async () => {
  const ble = new CharmBle();
  const buffer = Uint8Array.from([0, ...info, ...secret]);
  ble.chars.info = { readValue: async () => new DataView(buffer.buffer, 1, 8) };
  assert.equal((await ble.readInfo()).charmIdHex, null);
  ble.chars.info.readValue = async () => new DataView(buffer.buffer, 1);
  assert.equal((await ble.readInfo()).mapEnabled, true);
  assert.equal((await ble.readInfo(true)).claimSecret.length, 32);
});

test('claims require proof, reports omit user identity and client time, reads restrict fields', async () => {
  const cloud = new CharmCloud();
  cloud.url = 'https://example.test';
  cloud.anonKey = 'public';
  cloud.session = { access_token: 'session', user: { id: 'caller' } };
  const calls = [];
  cloud.rest = async (path, options) => { calls.push([path, options?.body]); return []; };
  await assert.rejects(cloud.claimCharm(id));
  await cloud.claimCharm('ab'.repeat(16));
  await cloud.reportSighting({ charmIdHex: id, lat: 12, lon: 77 });
  await cloud.fetchSightings(id);
  assert.deepEqual(calls[0], ['rpc/claim_charm', { p_secret: 'ab'.repeat(16) }]);
  assert.deepEqual(calls[1], ['rpc/report_sighting',
    { p_device_id: id, p_lat: 12, p_lon: 77, p_flags: 0, p_rssi: null, p_accuracy_m: null }]);
  assert.match(calls[2][0], /select=charm_id_hex,lat,lon,rssi,flags,seen_at,accuracy_m$/);
  cloud.saveLocalConfig('https://other.test', 'other');
  assert.equal(cloud.signedIn, false);
});
