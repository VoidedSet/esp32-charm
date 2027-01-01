import {
  UUID, OP, ST, PKT,
  fletcher16, encodeConfig, decodeConfig,
  ctlPlayback, ctlPose, ctlFx, ctlMapMode, ctlSimple, ctlCommit,
  ctlPairAuth, ctlPairCode, ctlBeaconFlags, ctlRotation, ctlImuConfig, packets,
} from './protocol.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hasNativeBridge = () => typeof window !== 'undefined' && Boolean(window.CharmNative);

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64 || '');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class CharmBle {
  constructor() {
    this.device = null;
    this.server = null;
    this.chars = {};
    this.nativeConnected = false;
    this.nativeName = 'Charm';
    this.queue = Promise.resolve();
    this.waiters = [];
    this.wakeLock = null;
    this.heartbeat = null;
    this.lastPlayback = null;
    this.onDisconnect = null;
    this.onConnected = null;
    this.onMode = null;
    this.onTapRegion = null;
    this.onMusicSync = null;
    this.onTogglePhoneDev = null;
    this.onMediaDebug = null;
    this.onLog = null;

    if (typeof window !== 'undefined') {
      window.__onCharmNativeEvent = (ev) => this.handleNativeEvent(ev);
    }
  }

  get isNative() {
    return hasNativeBridge();
  }

  get connected() {
    if (this.isNative) return this.nativeConnected;
    return Boolean(this.server && this.server.connected);
  }

  get deviceName() {
    if (this.isNative) return this.nativeName || 'Charm';
    return this.device?.name || 'Charm';
  }

  log(msg) {
    if (this.onLog) this.onLog(msg);
  }

  enqueue(fn) {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => {});
    return p;
  }

  handleNativeEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'beacon') return this.onBeacon?.(ev.bytes, ev.rssi);
    if (ev.type === 'scanError') return this.onScanError?.(ev.message);
    if (ev.type === 'connectionError') return this.onConnectionError?.(ev.message);
    if (ev.type === 'connected') {
      if (this.nativeConnected) return;
      this.nativeConnected = true;
      this.nativeName = ev.name || 'Charm';
      this.log(`Connected to ${this.nativeName}`);
      if (this.onConnected) this.onConnected();
    } else if (ev.type === 'disconnected') {
      this.nativeConnected = false;
      this.handleDisconnect();
    } else if (ev.type === 'status' && Array.isArray(ev.bytes)) {
      this.dispatchStatusBytes(Uint8Array.from(ev.bytes));
    } else if (ev.type === 'musicSync' && this.onMusicSync) {
      this.onMusicSync(ev);
    } else if (ev.type === 'togglePhoneDev' && this.onTogglePhoneDev) {
      this.onTogglePhoneDev();
    } else if (ev.type === 'mediaDebug' && this.onMediaDebug) {
      this.onMediaDebug(ev);
    } else if (ev.type === 'log' && ev.message) {
      this.log(ev.message);
    }
  }

  async connect() {
    if (this.isNative) {
      window.CharmNative.connect();
      return;
    }
    if (!navigator.bluetooth) {
      throw new Error('Web Bluetooth is not available in this browser.');
    }
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [UUID.service] }],
    });
    this.device.addEventListener('gattserverdisconnected', () => this.handleDisconnect());
    this.server = await this.device.gatt.connect();
    const svc = await this.server.getPrimaryService(UUID.service);
    this.chars = {
      config:  await svc.getCharacteristic(UUID.config),
      control: await svc.getCharacteristic(UUID.control),
      data:    await svc.getCharacteristic(UUID.data),
      status:  await svc.getCharacteristic(UUID.status),
      info:    await svc.getCharacteristic(UUID.info),
    };
    this.chars.status.addEventListener('characteristicvaluechanged', (ev) => this.handleStatus(ev));
    await this.chars.status.startNotifications();
    this.log(`Connected to ${this.device.name || 'Charm'}`);
  }

  async disconnect() {
    this.stopHeartbeat();
    await this.releaseWakeLock();
    if (this.isNative) {
      window.CharmNative.disconnect();
      this.nativeConnected = false;
      return;
    }
    if (this.device && this.device.gatt.connected) {
      this.device.gatt.disconnect();
    }
  }

  handleDisconnect() {
    this.stopHeartbeat();
    this.releaseWakeLock();
    this.chars = {};
    this.server = null;
    this.nativeConnected = false;
    for (const w of this.waiters.splice(0)) {
      clearTimeout(w.timer);
      w.reject(new Error('Disconnected'));
    }
    this.log('Disconnected from Charm');
    if (this.onDisconnect) this.onDisconnect();
  }

  dispatchStatusBytes(bytes) {
    if (!bytes || bytes.length < 1) return;
    const code = bytes[0];
    const a = bytes.length > 1 ? bytes[1] : 0;
    if (code === ST.MODE && this.onMode) {
      this.onMode(a);
    }
    if (code === ST.TAP_REGION && this.onTapRegion) {
      this.onTapRegion(a, bytes.length > 2 ? bytes[2] : 0, bytes.length > 3 ? bytes[3] : 0);
    }
    for (let i = 0; i < this.waiters.length; i++) {
      if (this.waiters[i].codes.includes(code)) {
        const [w] = this.waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(w.full ? { code, a, b: bytes[2] || 0, c: bytes[3] || 0 } : code);
        break;
      }
    }
  }

  handleStatus(ev) {
    const dv = ev.target.value;
    if (!dv || dv.byteLength < 1) return;
    this.dispatchStatusBytes(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
  }

  waitForStatus(codes, timeoutMs = 4500, full = false) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(entry);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error('Timed out waiting for device ACK'));
      }, timeoutMs);
      const entry = { codes, resolve, reject, timer, full };
      this.waiters.push(entry);
    });
  }

  waitForStatusFull(codes, timeoutMs = 6000) {
    return this.waitForStatus(codes, timeoutMs, true);
  }

  async readInfo(includeClaim = false) {
    const b = this.isNative
      ? base64ToBytes(window.CharmNative.readInfoBase64())
      : await this.enqueue(async () => {
        const dv = await this.chars.info.readValue();
        return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      });
    if (b.length < 7) throw new Error('Could not read Charm info. Tap to reconnect.');
    const flags = b[7] || 0;
    return {
      protoVer: b[0], fw: `${b[1]}.${b[2]}`, coverSize: b[3],
      ringW: b[4] | (b[5] << 8), ringH: b[6],
      setupDone: Boolean(flags & 1), pairingEnabled: Boolean(flags & 2),
      mapEnabled: Boolean(flags & 4),
      claimSecret: includeClaim && b.length >= 30
        ? Array.from(b.slice(14, 30), v => v.toString(16).padStart(2, '0')).join('')
        : null,
      charmIdHex: b.length >= 14
        ? Array.from(b.slice(8, 14), v => v.toString(16).padStart(2, '0')).join(':')
        : null,
    };
  }

  async authenticate(token8) {
    const p = this.waitForStatusFull([ST.PAIR_OK, ST.PAIR_REQ], 6000);
    await this.writeControl(ctlPairAuth(token8));
    const res = await p;
    if (res.code === ST.PAIR_OK) return { ok: true, setupDone: Boolean(res.a & 1) };
    return { ok: false, needCode: true };
  }

  async submitPairCode(codeStr, token8) {
    const p = this.waitForStatusFull([ST.PAIR_OK, ST.PAIR_BAD], 6000);
    await this.writeControl(ctlPairCode(codeStr, token8));
    const res = await p;
    if (res.code === ST.PAIR_OK) return { ok: true, setupDone: Boolean(res.a & 1) };
    return { ok: false, attemptsLeft: res.a };
  }

  async completeFirstSetup() {
    return this.writeControl(ctlSimple(OP.FIRST_SETUP_DONE));
  }

  async resetPairing() {
    return this.writeControl(ctlSimple(OP.PAIR_RESET));
  }

  async setBeaconFlags(flags) {
    return this.writeControl(ctlBeaconFlags(flags));
  }

  async setRotation(rot) {
    return this.writeControl(ctlRotation(rot));
  }

  async setImuConfig(flags, angleDeg = 0) {
    return this.writeControl(ctlImuConfig(flags, angleDeg));
  }

  async readConfig() {
    if (this.isNative) {
      const b = base64ToBytes(window.CharmNative.readConfigBase64());
      return decodeConfig(b);
    }
    return this.enqueue(async () => {
      const dv = await this.chars.config.readValue();
      return decodeConfig(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
    });
  }

  async writeConfig(cfg) {
    if (!this.connected) return;
    const wire = encodeConfig(cfg);
    if (this.isNative) {
      window.CharmNative.writeConfigBase64(bytesToBase64(wire));
      return;
    }
    return this.enqueue(() => this.chars.config.writeValueWithResponse(wire));
  }

  async writeControl(bytes) {
    if (!this.connected) return;
    if (this.isNative) {
      window.CharmNative.writeControlBase64(bytesToBase64(bytes));
      return;
    }
    return this.enqueue(() => this.chars.control.writeValueWithResponse(bytes));
  }

  async sendPose(id, holdSec = 3) {
    return this.writeControl(ctlPose(id, holdSec));
  }

  async sendFx(id) {
    return this.writeControl(ctlFx(id));
  }

  async wake() {
    return this.writeControl(ctlSimple(OP.WAKE));
  }

  async resetConfig() {
    return this.writeControl(ctlSimple(OP.RESET));
  }

  async reroll() {
    return this.writeControl(ctlSimple(OP.REROLL));
  }

  async clearCover() {
    return this.writeControl(ctlSimple(OP.CLEAR_COVER));
  }

  async sendMapMode(active, timeOfDay = 0) {
    return this.writeControl(ctlMapMode(active, timeOfDay));
  }

  async sendMapData(bytes, onProgress) {
    return this.transferBlob(
      PKT.MAP, OP.MAP_BEGIN, OP.MAP_COMMIT, ST.MAP_OK, ST.MAP_BAD, bytes, onProgress,
    );
  }

  async sendPlayback(playing, accentRgb, textRgb = null) {
    this.lastPlayback = { playing, accentRgb: [...accentRgb], textRgb: textRgb ? [...textRgb] : null };
    if (playing) {
      this.startHeartbeat();
      await this.requestWakeLock();
    } else {
      this.stopHeartbeat();
      await this.releaseWakeLock();
    }
    if (!this.connected) return;
    return this.writeControl(ctlPlayback(playing, accentRgb, textRgb));
  }

  startHeartbeat() {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      if (this.connected && this.lastPlayback?.playing) {
        this.writeControl(
          ctlPlayback(true, this.lastPlayback.accentRgb, this.lastPlayback.textRgb),
        ).catch(() => {});
      }
    }, 9000);
  }

  stopHeartbeat() {
    if (this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  async requestWakeLock() {
    if (this.isNative) return;
    if (this.wakeLock || !('wakeLock' in navigator)) return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLock.addEventListener('release', () => { this.wakeLock = null; });
    } catch {
      // Ignore if page is hidden or battery saver blocks wake lock
    }
  }

  async releaseWakeLock() {
    if (!this.wakeLock) return;
    try { await this.wakeLock.release(); } catch {}
    this.wakeLock = null;
  }

  async transferBlob(type, beginOp, commitOp, okCode, badCode, bytes, onProgress) {
    if (!this.connected) return false;
    if (this.isNative) {
      const ok = window.CharmNative.transferBlobBase64(type, beginOp, commitOp, okCode, badCode, bytesToBase64(bytes));
      if (onProgress) onProgress(1);
      if (!ok) throw new Error('Native BLE transfer failed');
      return true;
    }
    return this.enqueue(async () => {
      const sum = fletcher16(bytes);
      const canNoRsp = Boolean(this.chars.data.properties.writeWithoutResponse);

      for (let attempt = 0; attempt < 2; attempt++) {
        let chunk = attempt === 0 ? 160 : 80;
        await this.chars.control.writeValueWithResponse(ctlSimple(beginOp));

        let sent = 0;
        let idx = 0;
        const list = [...packets(type, bytes, chunk)];
        for (let i = 0; i < list.length; i++) {
          const pkt = list[i];
          try {
            if (canNoRsp) await this.chars.data.writeValueWithoutResponse(pkt);
            else await this.chars.data.writeValueWithResponse(pkt);
          } catch (err) {
            if (chunk > 40) {
              chunk = Math.max(40, chunk >> 1);
              this.log(`BLE write error, retrying with ${chunk}B chunks`);
              break;
            }
            throw err;
          }
          sent += pkt.length - 3;
          idx++;
          if (onProgress) onProgress(sent / bytes.length);
          if (canNoRsp && idx % 6 === 0) await sleep(12);
        }

        if (sent !== bytes.length) continue;
        const ackPromise = this.waitForStatus([okCode, badCode]);
        await this.chars.control.writeValueWithResponse(ctlCommit(commitOp, bytes.length, sum));
        const res = await ackPromise;
        if (res === okCode) return true;
        const label = type === PKT.COVER ? 'cover' : (type === PKT.MAP ? 'map' : 'ring');
        this.log(`Checksum mismatch on ${label}, retrying...`);
      }
      throw new Error('Transfer failed after retry');
    });
  }

  transferCover(bytes, onProgress) {
    return this.transferBlob(
      PKT.COVER, OP.COVER_BEGIN, OP.COVER_COMMIT, ST.COVER_OK, ST.COVER_BAD, bytes, onProgress,
    );
  }

  transferRing(bytes, onProgress) {
    return this.transferBlob(
      PKT.RING, OP.RING_BEGIN, OP.RING_COMMIT, ST.RING_OK, ST.RING_BAD, bytes, onProgress,
    );
  }
}
