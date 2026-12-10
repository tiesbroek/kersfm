const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const createStation = require('./station');
const { Readable } = require('stream');
const { WebSocketServer } = require('ws');
const ffmpeg = process.env.FFMPEG_PATH || require('ffmpeg-static');

const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.DJ_PASSWORD || crypto.randomBytes(4).toString('hex');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 * 1024 });

const chat = [];
const requests = [];
const failed = new Map();    // ip -> { count, until }
let nextId = 1;
const DJ_TOKEN = crypto.randomBytes(24).toString('hex');   // alleen ingelogde DJ's mogen zoeken
const AUDIUS = 'https://api.audius.co/v1';

app.use(express.static(path.join(__dirname, 'public')));

function onlyDj(req, res, next) {
  if (req.query.token !== DJ_TOKEN) return res.status(403).send('Alleen voor DJ\'s');
  next();
}

async function audiusTracks(q) {
  const url = q
    ? `${AUDIUS}/tracks/search?query=${encodeURIComponent(q)}&app_name=KersFM`
    : `${AUDIUS}/tracks/trending?app_name=KersFM`;
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(r.status);
  const { data = [] } = await r.json();
  return data
    .filter(t => t.is_streamable !== false && !t.is_stream_gated && t.access?.stream !== false
      && !t.allowed_api_keys && t.duration < 900)
    .slice(0, 25)
    .map(t => ({
      id: t.id,
      title: t.title,
      artist: t.user?.name || 'Onbekend',
      duration: t.duration,
      image: t.artwork?.['480x480'] || t.artwork?.['150x150'] || null,
      link: t.permalink ? `https://audius.co${t.permalink}` : null
    }));
}

// Muziek zoeken (leeg zoekveld = wat nu populair is)
app.get('/api/search', onlyDj, async (req, res) => {
  try {
    res.json(await audiusTracks(String(req.query.q || '').slice(0, 100).trim()));
  } catch (err) {
    console.error('Zoeken mislukt:', err.message);
    res.status(502).json({ error: 'Zoeken lukt nu niet. Probeer het zo nog eens.' });
  }
});

// Het nummer loopt via onze server, zodat de DJ-mixer het geluid mag gebruiken
app.get('/api/track/:id', onlyDj, async (req, res) => {
  if (!/^[A-Za-z0-9]+$/.test(req.params.id)) return res.sendStatus(400);
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  try {
    const r = await fetch(`${AUDIUS}/tracks/${req.params.id}/stream?app_name=KersFM`, {
      headers: req.headers.range ? { range: req.headers.range } : {},
      signal: abort.signal
    });
    if (!r.ok) return res.sendStatus(502);
    res.status(r.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      if (r.headers.get(h)) res.setHeader(h, r.headers.get(h));
    }
    const body = Readable.fromWeb(r.body);
    body.on('error', () => res.destroy());
    body.pipe(res);
  } catch (err) {
    if (!res.headersSent) res.sendStatus(502);
  }
});

const station = createStation({
  ffmpeg,
  getAutoTracks: () => audiusTracks(''),
  trackStreamUrl: id => `${AUDIUS}/tracks/${id}/stream?app_name=KersFM`,
  onChange: () => sendStatus()
});
app.get('/stream', (req, res) => station.addListener(res));

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}
function broadcast(msg, djOnly = false) {
  for (const ws of wss.clients) if (!djOnly || ws.dj) send(ws, msg);
}
function sendStatus() { broadcast(station.status()); }
function sendRecordings() { broadcast({ type: 'recordings', recordings: station.recordings() }, true); }
const safeUrl = (v, start) => String(v || '').startsWith(start) ? String(v).slice(0, 400) : null;

// Titel en hoes van een Spotify-link (openbare oEmbed, geen account of sleutel nodig)
async function spotifyInfo(link) {
  const match = String(link).match(/https:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]{22})/);
  if (!match) return null;
  const url = `https://open.spotify.com/track/${match[1]}`;
  try {
    const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`,
      { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return { url, title: null, image: null };
    const j = await r.json();
    return { url, title: j.title || null, image: j.thumbnail_url || null };
  } catch {
    return { url, title: null, image: null };
  }
}

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function tooFast(ws, key, ms) {
  const now = Date.now();
  if (now - (ws[key] || 0) < ms) return true;
  ws[key] = now;
  return false;
}

wss.on('connection', (ws, req) => {
  const ip = req.socket.remoteAddress;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  send(ws, station.status());
  send(ws, { type: 'chat-history', messages: chat });

  ws.on('message', async (data, isBinary) => {
    if (isBinary) {
      station.feed(ws, data);
      return;
    }
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'dj-auth') {
      const f = failed.get(ip);
      if (f && f.count >= 5 && f.until > Date.now()) {
        return send(ws, { type: 'auth-fail', text: 'Te vaak fout. Wacht een minuut.' });
      }
      const a = crypto.createHash('sha256').update(String(msg.password ?? '')).digest();
      const b = crypto.createHash('sha256').update(PASSWORD).digest();
      if (!crypto.timingSafeEqual(a, b)) {
        const count = f && f.until > Date.now() ? f.count + 1 : 1;
        failed.set(ip, { count, until: Date.now() + 60000 });
        return send(ws, { type: 'auth-fail', text: 'Verkeerd wachtwoord.' });
      }
      failed.delete(ip);
      ws.dj = clean(msg.name, 24) || 'DJ';
      send(ws, { type: 'auth-ok', name: ws.dj, token: DJ_TOKEN });
      send(ws, { type: 'requests', requests });
      send(ws, { type: 'recordings', recordings: station.recordings() });
      return;
    }

    if (msg.type === 'ping') return;   // houdt de server wakker zolang iemand luistert

    if (msg.type === 'react') {
      if (['❤️', '🔥', '🍒', '👏', '🎉'].includes(msg.emoji) && !tooFast(ws, 'lastReact', 600)) {
        broadcast({ type: 'react', emoji: msg.emoji });
      }
      return;
    }

    if (msg.type === 'chat') {
      const text = clean(msg.text, 200);
      if (!text || tooFast(ws, 'lastChat', 1500)) return;
      const item = {
        id: nextId++,
        name: ws.dj || clean(msg.name, 24) || 'Luisteraar',
        text,
        dj: !!ws.dj
      };
      chat.push(item);
      if (chat.length > 50) chat.shift();
      return broadcast({ type: 'chat', message: item });
    }

    if (msg.type === 'request') {
      const text = clean(msg.text, 200);
      if (!text) return;
      if (!ws.dj && tooFast(ws, 'lastRequest', 20000)) {
        return send(ws, { type: 'error', text: 'Even wachten voor je volgende verzoekje.' });
      }
      const spotify = await spotifyInfo(text);
      const item = {
        id: nextId++,
        name: ws.dj || clean(msg.name, 24) || 'Luisteraar',
        text: spotify?.title || text,
        url: spotify?.url || null,
        image: spotify?.image || null
      };
      requests.push(item);
      if (requests.length > 50) requests.shift();
      send(ws, { type: 'request-ok' });
      return broadcast({ type: 'requests', requests }, true);
    }

    if (!ws.dj) return;   // alles hieronder is alleen voor DJ's

    if (msg.type === 'live-start') {
      const error = station.startLive(ws, ws.dj);
      send(ws, error ? { type: 'error', text: error } : { type: 'live-ok' });
    }
    else if (msg.type === 'live-stop') {
      if (station.stopLive(ws)) send(ws, { type: 'stopped' });
      setTimeout(sendRecordings, 1500);
    }
    else if (msg.type === 'now-playing' && station.isOwner(ws)) {
      station.nowPlaying({
        title: clean(msg.title, 120),
        link: safeUrl(msg.link, 'https://audius.co/'),
        image: safeUrl(msg.image, 'https://')
      });
    }
    else if (msg.type === 'recording-delete') {
      station.deleteRecording(String(msg.id));
      sendRecordings();
    }
    else if (msg.type === 'request-done') {
      const i = requests.findIndex(r => r.id === msg.id);
      if (i >= 0) requests.splice(i, 1);
      broadcast({ type: 'requests', requests }, true);
    }
    else if (msg.type === 'chat-delete') {
      const i = chat.findIndex(m => m.id === msg.id);
      if (i >= 0) chat.splice(i, 1);
      broadcast({ type: 'chat-history', messages: chat });
    }
  });

  ws.on('close', () => { if (station.stopLive(ws)) setTimeout(sendRecordings, 1500); });
  ws.on('error', () => {});
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, () => {
  console.log(`\n  KersFM draait!`);
  console.log(`  Luisteren: http://localhost:${PORT}`);
  console.log(`  DJ-paneel: http://localhost:${PORT}/dj.html`);
  if (!process.env.DJ_PASSWORD) console.log(`  DJ-wachtwoord (nieuw bij elke start): ${PASSWORD}`);
  console.log('');
});
