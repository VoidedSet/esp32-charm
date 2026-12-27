// Zero-dependency Supabase Auth + PostgREST client for Charm profile sync, adaptive traits & places.
const LS_CFG = 'charm.sb.cfg.v1';
const LS_SESSION = 'charm.sb.session.v1';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Derive adaptive pet personality traits from recent interaction events and places visited.
 */
export function computeAdaptiveTraits(events = [], placesCount = 0, prevTraits = null) {
  let playEvents = 0;
  let musicEvents = 0;
  for (const ev of events) {
    const t = ev.event_type || ev.type || '';
    if (t === 'poke' || t === 'pose' || t === 'fx' || t === 'shape_change' || t === 'color_change') {
      playEvents++;
    } else if (t === 'music_start' || t === 'music_stop') {
      musicEvents++;
    }
  }
  const interactionCount = events.length;
  const playfulness = clamp(Math.round(35 + playEvents * 4), 10, 100);
  const musicAffinity = clamp(Math.round(30 + musicEvents * 7), 10, 100);
  const explorer = clamp(Math.round(15 + placesCount * 12), 10, 100);
  const suggestedEnergy = playfulness >= 68 ? 2 : (playfulness <= 32 ? 0 : 1);
  return { playfulness, musicAffinity, explorer, interactionCount, suggestedEnergy };
}

export class CharmCloud {
  constructor() {
    this.url = '';
    this.anonKey = '';
    this.session = null;
    this.charmRow = null;
    this.loadLocal();
  }

  loadLocal() {
    try {
      const cfg = JSON.parse(localStorage.getItem(LS_CFG) || 'null');
      if (cfg) {
        this.url = String(cfg.url || '').replace(/\/+$/, '');
        this.anonKey = String(cfg.anonKey || '').trim();
      }
      const sess = JSON.parse(localStorage.getItem(LS_SESSION) || 'null');
      if (sess && sess.access_token) this.session = sess;
    } catch {}
  }

  saveLocalConfig(url, anonKey) {
    const next = String(url || '').trim().replace(/\/+$/, '');
    if (next && !/^https:\/\/[^/?#@]+$/i.test(next)) throw new Error('Enter the HTTPS project URL');
    if (next !== this.url || anonKey !== this.anonKey) this.clearSession();
    this.url = next;
    this.anonKey = String(anonKey || '').trim();
    try {
      localStorage.setItem(LS_CFG, JSON.stringify({ url: this.url, anonKey: this.anonKey }));
    } catch {}
  }

  saveSession(data) {
    if (!data || !data.access_token) return;
    this.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || this.session?.refresh_token || '',
      expires_at: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
      user: data.user || this.session?.user || null,
    };
    try { localStorage.setItem(LS_SESSION, JSON.stringify(this.session)); } catch {}
  }

  clearSession() {
    this.session = null;
    this.charmRow = null;
    try { localStorage.removeItem(LS_SESSION); } catch {}
  }

  get configured() {
    return Boolean(this.url && this.anonKey);
  }

  get signedIn() {
    return Boolean(this.configured && this.session?.access_token);
  }

  get userId() {
    return this.session?.user?.id || null;
  }

  get userEmail() {
    return this.session?.user?.email || '';
  }

  async loadEnv() {
    try {
      const res = await fetch('./env.json', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.supabaseUrl && !this.url) this.url = String(data.supabaseUrl).trim().replace(/\/+$/, '');
      if (data?.supabaseAnonKey && !this.anonKey) this.anonKey = String(data.supabaseAnonKey).trim();
    } catch {}
  }

  async authReq(path, body) {
    if (!this.configured) throw new Error('Set Supabase URL & Anon Key first');
    const res = await fetch(`${this.url}/auth/v1/${path}`, {
      method: 'POST',
      headers: {
        apikey: this.anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error_description || data.msg || data.message || `Auth failed (${res.status})`);
    }
    return data;
  }

  async signUp(email, password) {
    const data = await this.authReq('signup', { email, password });
    if (data.access_token) this.saveSession(data);
    return data;
  }

  async signIn(email, password) {
    const data = await this.authReq('token?grant_type=password', { email, password });
    this.saveSession(data);
    return data;
  }

  async signOut() {
    if (this.signedIn) {
      fetch(`${this.url}/auth/v1/logout`, {
        method: 'POST',
        headers: {
          apikey: this.anonKey,
          Authorization: `Bearer ${this.session.access_token}`,
        },
      }).catch(() => {});
    }
    this.clearSession();
  }

  async ensureSession() {
    if (!this.signedIn) return null;
    if (Date.now() < (this.session.expires_at || 0)) return this.session.access_token;
    if (!this.session.refresh_token) {
      this.clearSession();
      throw new Error('Supabase session expired; sign in again');
    }
    const session = this.session;
    if (!this.refresh || this.refresh.session !== session) {
      this.refresh = { session, task: this.authReq('token?grant_type=refresh_token', {
        refresh_token: session.refresh_token,
      }).finally(() => { if (this.refresh?.session === session) this.refresh = null; }) };
    }
    const data = await this.refresh.task;
    if (this.session === session) this.saveSession(data);
    else if (this.session?.access_token !== data.access_token) throw new Error('Account changed');
    return this.session.access_token;
  }

  async rest(path, { method = 'GET', body = null, prefer = '' } = {}) {
    const user = this.userId;
    const token = await this.ensureSession();
    if (user !== this.userId) throw new Error("Account changed");
    if (!token) throw new Error('Not signed in');
    const headers = {
      apikey: this.anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(`${this.url}/rest/v1/${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (user !== this.userId) throw new Error("Account changed");
    if (res.status === 204) return null;
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      throw new Error(data?.message || data?.hint || `Supabase REST ${res.status}`);
    }
    return data;
  }

  async ownedIds() {
    const rows = await this.rest('charm_claims?select=device_id&order=claimed_at.desc');
    return rows.map(row => row.device_id);
  }

  async claimCharm(secret) {
    if (!/^[a-f0-9]{32}$/.test(secret || '')) throw new Error('Update Charm firmware and pair again to link.');
    return this.rest('rpc/claim_charm', { method: 'POST', body: { p_secret: secret } });
  }

  async fetchCharm(deviceId) {
    if (!this.signedIn || !this.userId) return null;
    const rows = await this.rest(
      `charms?user_id=eq.${encodeURIComponent(this.userId)}&device_id=eq.${encodeURIComponent(deviceId)}&select=*`,
    );
    this.charmRow = Array.isArray(rows) && rows.length ? rows[0] : null;
    return this.charmRow;
  }

  async upsertCharm({ deviceId, name = 'charm', config = {}, traits = null } = {}) {
    if (!this.signedIn || !this.userId) return null;
    const now = new Date().toISOString();
    await this.rest('profiles?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: { id: this.userId, charm_name: name, updated_at: now },
    });
    const payload = {
      user_id: this.userId,
      device_id: deviceId,
      name,
      config,
      last_seen_at: now,
      updated_at: now,
    };
    if (traits) payload.traits = traits;
    const rows = await this.rest('charms?on_conflict=user_id,device_id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=representation',
      body: payload,
    });
    if (Array.isArray(rows) && rows.length) this.charmRow = rows[0];
    return this.charmRow;
  }

  async logEvent(charmRowId, eventType, payload = {}) {
    if (!this.signedIn || !this.userId) return;
    await this.rest('charm_events', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        user_id: this.userId,
        charm_id: charmRowId || this.charmRow?.id || null,
        event_type: eventType,
        payload,
      },
    });
  }

  async fetchRecentEvents(charmRowId, limit = 50) {
    if (!this.signedIn || !this.userId) return [];
    const filter = charmRowId ? `&charm_id=eq.${encodeURIComponent(charmRowId)}` : '';
    const rows = await this.rest(
      `charm_events?user_id=eq.${encodeURIComponent(this.userId)}${filter}&order=created_at.desc&limit=${limit}&select=event_type,payload,created_at`,
    );
    return Array.isArray(rows) ? rows : [];
  }

  async fetchPlaces(charmRowId, limit = 15) {
    if (!this.signedIn || !this.userId) return [];
    const filter = charmRowId ? `&charm_id=eq.${encodeURIComponent(charmRowId)}` : '';
    const rows = await this.rest(
      `charm_places?user_id=eq.${encodeURIComponent(this.userId)}${filter}&order=last_seen_at.desc&limit=${limit}&select=*`,
    );
    return Array.isArray(rows) ? rows : [];
  }

  async recordPlace(charmRowId, { lat, lon, areaName = 'unknown' }) {
    if (!this.signedIn || !this.userId || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const recent = await this.fetchPlaces(charmRowId, 1);
    const now = new Date().toISOString();
    if (recent.length) {
      const last = recent[0];
      const dist = haversineMeters(lat, lon, last.lat, last.lon);
      if (dist < 150) {
        const rows = await this.rest(`charm_places?id=eq.${last.id}`, {
          method: 'PATCH',
          prefer: 'return=representation',
          body: {
            visit_count: (last.visit_count || 1) + 1,
            area_name: areaName || last.area_name,
            last_seen_at: now,
          },
        });
        return Array.isArray(rows) ? rows[0] : last;
      }
    }
    const rows = await this.rest('charm_places', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        user_id: this.userId,
        charm_id: charmRowId || this.charmRow?.id || null,
        lat,
        lon,
        area_name: areaName || 'unknown',
        visit_count: 1,
        first_seen_at: now,
        last_seen_at: now,
      },
    });
    return Array.isArray(rows) ? rows[0] : null;
  }

  async reportSighting({ charmIdHex, lat, lon, rssi = null, flags = 0, accuracy = null }) {
    if (!this.signedIn || !charmIdHex || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    await this.rest('rpc/report_sighting', {
      method: 'POST',
      body: { p_device_id: charmIdHex.toLowerCase(), p_lat: lat, p_lon: lon, p_rssi: rssi, p_flags: flags, p_accuracy_m: accuracy },
    });
  }

  async fetchSightings(charmIdHex, limit = 10) {
    if (!this.signedIn || !charmIdHex) return [];
    const rows = await this.rest(
      `charm_sightings?charm_id_hex=eq.${encodeURIComponent(charmIdHex.toLowerCase())}&order=seen_at.desc&limit=${limit}&select=charm_id_hex,lat,lon,rssi,flags,seen_at,accuracy_m`,
    );
    return Array.isArray(rows) ? rows : [];
  }
}
