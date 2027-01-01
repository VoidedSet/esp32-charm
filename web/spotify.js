// Zero-backend Spotify Web API OAuth 2.0 PKCE bridge.
const LS_PREFIX = 'charm.spotify.';

function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256(str) {
  const data = new TextEncoder().encode(str);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

function randomVerifier(len = 64) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return b64url(bytes);
}

export class SpotifyBridge {
  constructor() {
    this.timer = null;
    this.lastKey = '';
    this.onTrack = null;
    this.onStatus = null;
  }

  get clientId() { return localStorage.getItem(LS_PREFIX + 'clientId') || ''; }
  set clientId(v) { localStorage.setItem(LS_PREFIX + 'clientId', (v || '').trim()); }

  get accessToken() { return localStorage.getItem(LS_PREFIX + 'access') || ''; }
  get refreshToken() { return localStorage.getItem(LS_PREFIX + 'refresh') || ''; }
  get expiresAt() { return Number(localStorage.getItem(LS_PREFIX + 'exp') || 0); }

  get authenticated() {
    return Boolean(this.accessToken || this.refreshToken);
  }

  setTokens(tok) {
    if (tok.access_token) localStorage.setItem(LS_PREFIX + 'access', tok.access_token);
    if (tok.refresh_token) localStorage.setItem(LS_PREFIX + 'refresh', tok.refresh_token);
    if (tok.expires_in) localStorage.setItem(LS_PREFIX + 'exp', String(Date.now() + (tok.expires_in - 60) * 1000));
  }

  logout() {
    this.stopPolling();
    for (const k of ['access', 'refresh', 'exp', 'verifier']) localStorage.removeItem(LS_PREFIX + k);
    this.lastKey = '';
    if (this.onStatus) this.onStatus('Disconnected from Spotify');
  }

  async authorize(clientId, redirectUri) {
    this.clientId = clientId;
    if (!this.clientId) throw new Error('Enter your Spotify Client ID first.');
    const verifier = randomVerifier();
    localStorage.setItem(LS_PREFIX + 'verifier', verifier);
    localStorage.setItem(LS_PREFIX + 'redirect', redirectUri);
    const challenge = b64url(await sha256(verifier));

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      scope: 'user-read-currently-playing user-read-playback-state user-modify-playback-state',
      redirect_uri: redirectUri,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    });
    window.location.assign('https://accounts.spotify.com/authorize?' + params.toString());
  }

  async handleCallback() {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const err = url.searchParams.get('error');
    if (err) {
      url.searchParams.delete('error');
      history.replaceState({}, '', url.pathname + url.search);
      throw new Error(`Spotify login error: ${err}`);
    }
    if (!code) return false;

    const verifier = localStorage.getItem(LS_PREFIX + 'verifier');
    const redirectUri = localStorage.getItem(LS_PREFIX + 'redirect') || (url.origin + url.pathname);
    if (!verifier || !this.clientId) {
      url.searchParams.delete('code');
      url.searchParams.delete('state');
      history.replaceState({}, '', url.pathname + url.search);
      throw new Error(`Origin mismatch: open ${url.origin}${url.pathname}?dev=1 before clicking Connect Spotify.`);
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: this.clientId,
      code_verifier: verifier,
    });
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Spotify token exchange failed (${res.status}) ${detail}`.trim());
    }
    this.setTokens(await res.json());
    localStorage.removeItem(LS_PREFIX + 'verifier');

    url.searchParams.delete('code');
    url.searchParams.delete('state');
    history.replaceState({}, '', url.pathname + url.search);
    return true;
  }

  async ensureToken() {
    if (this.accessToken && Date.now() < this.expiresAt) return this.accessToken;
    if (!this.refreshToken || !this.clientId) throw new Error('Spotify session expired; please reconnect.');

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: this.refreshToken,
      client_id: this.clientId,
    });
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      this.logout();
      throw new Error(`Spotify token refresh failed (${res.status}) ${detail}`.trim());
    }
    this.setTokens(await res.json());
    return this.accessToken;
  }

  startPolling(intervalMs = 4000) {
    this.stopPolling();
    const tick = async () => {
      try {
        const waitMs = await this.pollOnce();
        this.timer = setTimeout(tick, waitMs ?? intervalMs);
      } catch (err) {
        if (this.onStatus) this.onStatus(err.message);
        this.timer = setTimeout(tick, intervalMs * 2);
      }
    };
    tick();
  }

  stopPolling() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async pollOnce() {
    const token = await this.ensureToken();
    const res = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 429) {
      const sec = Number(res.headers.get('Retry-After') || 5);
      if (this.onStatus) this.onStatus(`Rate-limited; retrying in ${sec}s`);
      return sec * 1000;
    }
    if (res.status === 401) {
      localStorage.setItem(LS_PREFIX + 'exp', '0');
      return 500;
    }
    if (res.status === 204) {
      this.emit({ playing: false, trackId: '', title: '', artist: '', albumArtUrl: '' });
      if (this.onStatus) this.onStatus('Nothing playing on Spotify');
      return null;
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Spotify API ${res.status}${detail ? ': ' + detail : ''}`);
    }

    const data = await res.json();
    const item = data.item;
    if (!item) {
      this.emit({ playing: false, trackId: '', title: '', artist: '', albumArtUrl: '' });
      return null;
    }
    const imgs = item.album?.images || [];
    // Pick smallest image >= 120px (usually 300x300) for fast cover download
    const art = [...imgs].sort((a, b) => a.width - b.width).find((i) => i.width >= 120) || imgs[0];
    const track = {
      playing: Boolean(data.is_playing),
      trackId: item.id || item.name,
      title: item.name || 'Unknown Track',
      artist: (item.artists || []).map((a) => a.name).join(', '),
      albumArtUrl: art?.url || '',
    };
    if (this.onStatus) {
      this.onStatus(`${track.playing ? 'Playing' : 'Paused'}: ${track.title} — ${track.artist}`);
    }
    this.emit(track);
    return null;
  }

  emit(track) {
    const key = `${track.playing ? 1 : 0}|${track.trackId}|${track.title}|${track.artist}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (this.onTrack) this.onTrack(track);
  }

  async control(action) {
    const token = await this.ensureToken();
    const map = {
      next: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/next' },
      prev: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/previous' },
      play: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/play' },
      pause: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/pause' },
    };
    const spec = map[action];
    if (!spec) return false;
    const res = await fetch(spec.url, {
      method: spec.method,
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok && res.status !== 204) {
      throw new Error(`Spotify ${action} failed (${res.status})`);
    }
    return true;
  }
}
