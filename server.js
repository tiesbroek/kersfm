const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const createStation = require('./station');
const createTop10 = require('./top10');
const createNews = require('./news');
const createShow = require('./show');
const createAccounts = require('./accounts');
const createModeration = require('./moderation');
const createDiscord = require('./discord');
const createLayouts = require('./layout');
const createYouTube = require('./youtube');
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
const accounts = createAccounts({ master: PASSWORD });
const moderation = createModeration();
const announce = createDiscord();
const layouts = createLayouts();
const senders = new Map();   // chatbericht -> wie het stuurde (niet zichtbaar voor anderen)
const AUDIUS = 'https://api.audius.co/v1';

app.use(express.static(path.join(__dirname, 'public')));

// donatieknop: alleen zichtbaar als DONATE_URL een https-link is
const DONATE_URL = String(process.env.DONATE_URL || '').trim();
app.get('/api/config', (req, res) => res.json({ donate: DONATE_URL.startsWith('https://') ? DONATE_URL : null }));

function onlyDj(req, res, next) {
  if (!accounts.validToken(req.query.token)) return res.status(403).send('Alleen voor DJ\'s');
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
      download: !!t.is_downloadable && !t.is_download_gated,   // alleen als de artiest het aanzet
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

// Titel bij een Spotify-link, zodat de DJ het nummer in eigen muziek of Audius kan zoeken
app.get('/api/spotify', onlyDj, async (req, res) => {
  const info = await spotifyInfo(String(req.query.url || '').slice(0, 300));
  if (!info?.title) return res.status(404).json({ error: 'Die Spotify-link herken ik niet. Gebruik de link van één nummer.' });
  res.json({ title: info.title });
});

// Downloaden mag alleen als de artiest dat zelf heeft aangezet; Audius is hierin leidend
app.get('/api/download/:id', onlyDj, async (req, res) => {
  if (!/^[A-Za-z0-9]+$/.test(req.params.id)) return res.sendStatus(400);
  try {
    const info = await fetch(`${AUDIUS}/tracks/${req.params.id}?app_name=KersFM`, { signal: AbortSignal.timeout(10000) });
    if (!info.ok) return res.sendStatus(502);
    const { data: t } = await info.json();
    if (!t?.is_downloadable || t.is_download_gated || !t.download?.url) return res.status(403).send('Deze artiest staat downloaden niet toe.');
    const r = await fetch(t.download.url, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) return res.sendStatus(502);
    for (const h of ['content-type', 'content-length', 'content-disposition']) {
      if (r.headers.get(h)) res.setHeader(h, r.headers.get(h));
    }
    const body = Readable.fromWeb(r.body);
    body.on('error', () => res.destroy());
    body.pipe(res);
  } catch (err) {
    console.error('Downloaden mislukt:', err.message);
    if (!res.headersSent) res.sendStatus(502);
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

// nonstop: populaire nummers, met het nummer van de week er elke vijf nummers tussen
async function autoTracks() {
  const tracks = await audiusTracks('');
  const wanted = show.weekSong();
  if (!wanted) return tracks;
  try {
    const words = createShow.norm(wanted).split(' ');
    const match = (await audiusTracks(wanted)).find(t => {
      const have = ` ${createShow.norm(`${t.artist} ${t.title}`)} `;
      return words.every(w => have.includes(` ${w} `));
    });
    if (!match) return tracks;
    const mixed = [];
    tracks.sort(() => Math.random() - 0.5).forEach((t, i) => { if (i % 5 === 0) mixed.push(match); mixed.push(t); });
    mixed.keepOrder = true;
    return mixed;
  } catch { return tracks; }
}

const station = createStation({
  ffmpeg,
  getAutoTracks: autoTracks,
  trackStreamUrl: id => `${AUDIUS}/tracks/${id}/stream?app_name=KersFM`,
  onChange: () => sendStatus()
});
app.get('/stream', (req, res) => station.addListener(res));
const youtube = createYouTube({
  ffmpeg, station,
  getTitle: () => status().title,
  onChange: state => broadcast(state, true)
});

const top10 = createTop10();
const news = createNews(items => broadcast({ type: 'news', items }));
const xmas = createTop10({ name: 'kersttop50', size: 50, maxVotes: 10 });
const charts = { top10, xmas };
const chartMsg = (chart, voter) => ({ type: 'top10', chart, songs: charts[chart].list(voter) });
function sendChart(chart) { sendEach(ws => chartMsg(chart, ws.voter)); }

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}
function broadcast(msg, djOnly = false) {
  for (const ws of wss.clients) if (!djOnly || ws.dj) send(ws, msg);
}
// tijdens de quiz blijft het nummer geheim
function status() {
  const s = station.status();
  show.listeners(s.listeners);
  if (!show.quizActive()) return s;
  return { ...s, title: '🤫 Raad het nummer!', link: null, image: null, history: s.history.slice(1), secret: true };
}
function sendStatus() { broadcast(status()); }
// bericht dat per verbinding kan verschillen
function sendEach(make, djOnly = false) {
  for (const ws of wss.clients) if (!djOnly || ws.dj) send(ws, make(ws));
}
const show = createShow({
  broadcast: (make, djOnly) => {
    sendEach(make, djOnly);
    if (make({}).type === 'quiz') sendStatus();
  }
});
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

// verzoekjes: DJ's zien alles, luisteraars alleen de tekst en het aantal stemmen
const byVotes = () => [...requests].sort((a, b) => b.voters.size - a.voters.size || a.id - b.id);
const requestsMsg = () => ({ type: 'requests', requests: byVotes().map(({ voters, ...r }) => ({ ...r, votes: voters.size })) });
const wishesMsg = voter => ({
  type: 'wishes',
  items: byVotes().filter(r => !r.fromDj).map(r => ({ id: r.id, text: r.text, votes: r.voters.size, mine: r.voters.has(voter) }))
});
function sendRequests() {
  broadcast(requestsMsg(), true);
  sendEach(ws => wishesMsg(ws.voter));
}
const modMsg = () => ({ type: 'moderation', words: moderation.words(), blocked: moderation.list() });
const accountsMsg = () => ({ type: 'accounts', djs: accounts.names() });
function sendToHead(msg) { for (const ws of wss.clients) if (ws.dj && ws.head) send(ws, msg); }
function endLive(ws) {
  if (!station.stopLive(ws)) return false;
  show.liveStop();
  setTimeout(sendRecordings, 1500);
  return true;
}
// verwijderde DJ's (of met een nieuw wachtwoord) gaan er meteen uit
function kick(id) {
  for (const ws of wss.clients) {
    if (!ws.dj || ws.account !== id) continue;
    if (endLive(ws)) send(ws, { type: 'stopped' });
    ws.dj = null;
    send(ws, { type: 'auth-fail', text: 'Je account is gewijzigd. Log opnieuw in.' });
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
  // achter de proxy van een host staat het echte adres in x-forwarded-for
  const voterIp = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || ip;
  ws.voter = voterIp;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  send(ws, status());
  send(ws, show.publicData());
  send(ws, show.pollFor(ws.voter));
  send(ws, show.quizMsg());
  send(ws, { type: 'chat-history', messages: chat });
  send(ws, { type: 'news', items: news.items() });
  send(ws, wishesMsg(ws.voter));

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
      const account = accounts.login(clean(msg.name, 24), String(msg.password ?? '').slice(0, 200));
      if (!account) {
        const count = f && f.until > Date.now() ? f.count + 1 : 1;
        failed.set(ip, { count, until: Date.now() + 60000 });
        return send(ws, { type: 'auth-fail', text: 'Verkeerde naam of wachtwoord.' });
      }
      failed.delete(ip);
      ws.dj = account.name || clean(msg.name, 24) || 'DJ';
      ws.head = account.head;
      ws.account = account.id;
      send(ws, { type: 'auth-ok', name: ws.dj, head: ws.head, token: accounts.token(account.id) });
      send(ws, { type: 'layout', layout: layouts.get(ws.dj) });
      send(ws, requestsMsg());
      send(ws, modMsg());
      if (ws.head) send(ws, accountsMsg());
      send(ws, { type: 'recordings', recordings: station.recordings() });
      send(ws, show.shouts());
      send(ws, show.stats());
      send(ws, youtube.state());
      return;
    }

    if (msg.type === 'hello') {
      if (/^[a-z0-9-]{8,40}$/i.test(msg.voter)) ws.voter = msg.voter;
      send(ws, show.pollFor(ws.voter));
      for (const chart in charts) send(ws, chartMsg(chart, ws.voter));
      send(ws, wishesMsg(ws.voter));
      return;
    }

    const blocked = !ws.dj && moderation.blocked(ws.voter, voterIp);
    if (blocked && ['vote', 'shout', 'chat', 'request', 'wish-vote'].includes(msg.type)) {
      if (!tooFast(ws, 'lastBlocked', 3000)) send(ws, { type: 'blocked', text: 'Je bent even geblokkeerd door een DJ.' });
      return;
    }

    if (msg.type === 'wish-vote') {
      const item = requests.find(r => r.id === msg.id && !r.fromDj);
      if (!item || tooFast(ws, 'lastWishVote', 400)) return;
      // een stem per adres, ook na het wissen van de browsergegevens
      if (item.voters.has(ws.voter)) {
        item.voters.delete(ws.voter);
        item.ips.delete(voterIp);
      } else if ((item.ips.get(voterIp) || 0) < 3) {
        item.voters.add(ws.voter);
        item.ips.set(voterIp, (item.ips.get(voterIp) || 0) + 1);
      }
      return sendRequests();
    }

    if (msg.type === 'vote') {
      const chart = msg.chart === 'xmas' ? 'xmas' : 'top10';
      if (tooFast(ws, 'lastVote', 800)) return send(ws, { type: 'vote-error', chart, text: 'Niet zo snel, probeer het nog eens.' });
      const error = typeof msg.id === 'number'
        ? charts[chart].toggle(msg.id, ws.voter, voterIp)
        : charts[chart].nominate(moderation.mask(clean(msg.title, 100)), ws.voter, voterIp);
      if (error) return send(ws, { type: 'vote-error', chart, text: error });
      send(ws, { type: 'vote-ok', chart });
      return sendChart(chart);
    }

    if (msg.type === 'poll-vote') return show.vote(msg.id, msg.choice, ws.voter);

    if (msg.type === 'shout') {
      const text = clean(msg.text, 150);
      if (!text) return;
      if (tooFast(ws, 'lastShout', 20000)) return send(ws, { type: 'shout-error', text: 'Even wachten voor je volgende groetje.' });
      show.shout(moderation.mask(clean(msg.name, 24) || 'Luisteraar'), moderation.mask(text));
      return send(ws, { type: 'shout-ok' });
    }

    if (msg.type === 'ping') return;   // houdt de server wakker zolang iemand luistert

    if (msg.type === 'react') {
      if (['❤️', '🔥', '🍒', '👏', '🎉'].includes(msg.emoji) && !tooFast(ws, 'lastReact', 600)) {
        broadcast({ type: 'react', emoji: msg.emoji });
        show.react(msg.emoji);
      }
      return;
    }

    if (msg.type === 'chat') {
      const text = clean(msg.text, 200);
      if (!text || tooFast(ws, 'lastChat', 1500)) return;
      const item = {
        id: nextId++,
        name: ws.dj || moderation.mask(clean(msg.name, 24) || 'Luisteraar'),
        text: ws.dj ? text : moderation.mask(text),
        dj: !!ws.dj
      };
      chat.push(item);
      senders.set(item.id, { name: item.name, voter: ws.voter, ip: voterIp });
      if (senders.size > 200) senders.delete(senders.keys().next().value);
      if (chat.length > 50) chat.shift();
      broadcast({ type: 'chat', message: item });
      const won = show.guess(text, item.name, ws.voter, item.dj);
      if (won) {
        const note = { id: nextId++, name: '🏅 Quiz', text: `${won.name} raadde het: ${won.answer}`, dj: true };
        chat.push(note);
        broadcast({ type: 'chat', message: note });
      }
      return;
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
        name: ws.dj || moderation.mask(clean(msg.name, 24) || 'Luisteraar'),
        text: moderation.mask(spotify?.title || text),
        url: spotify?.url || null,
        image: spotify?.image || null,
        fromDj: !!ws.dj,
        voters: new Set(),
        ips: new Map()
      };
      requests.push(item);
      if (requests.length > 50) requests.shift();
      send(ws, { type: 'request-ok' });
      return sendRequests();
    }

    if (!ws.dj) return;   // alles hieronder is alleen voor DJ's

    if (msg.type === 'layout-save') layouts.set(ws.dj, msg.layout);
    else if (msg.type === 'youtube-start') youtube.start();
    else if (msg.type === 'youtube-stop') youtube.stop();
    else if (msg.type === 'live-start') {
      const error = station.startLive(ws, ws.dj);
      if (!error) { show.liveStart(ws.dj); announce(ws.dj); }
      send(ws, error ? { type: 'error', text: error } : { type: 'live-ok' });
    }
    else if (msg.type === 'live-stop') {
      if (station.stopLive(ws)) { show.liveStop(); send(ws, { type: 'stopped' }); }
      setTimeout(sendRecordings, 1500);
    }
    else if (msg.type === 'now-playing' && station.isOwner(ws)) {
      station.nowPlaying({
        title: clean(msg.title, 120),
        link: safeUrl(msg.link, 'https://audius.co/'),
        image: safeUrl(msg.image, 'https://')
      });
      show.track(clean(msg.title, 120), station.status().listeners);
    }
    else if (msg.type === 'recording-delete') {
      station.deleteRecording(String(msg.id));
      sendRecordings();
    }
    else if (msg.type === 'request-done') {
      const i = requests.findIndex(r => r.id === msg.id);
      if (i >= 0) requests.splice(i, 1);
      sendRequests();
    }
    else if (msg.type === 'chat-block') {
      const who = senders.get(msg.id);
      const line = chat.find(m => m.id === msg.id);
      if (!who || line?.dj) return;
      moderation.block(who.name, who.voter, who.ip);
      // meteen ook alles van deze persoon uit de chat
      for (let i = chat.length - 1; i >= 0; i--) {
        if (!chat[i].dj && senders.get(chat[i].id)?.voter === who.voter) chat.splice(i, 1);
      }
      broadcast({ type: 'chat-history', messages: chat });
      broadcast(modMsg(), true);
    }
    else if (msg.type === 'chat-unblock') { moderation.unblock(msg.id); broadcast(modMsg(), true); }
    else if (msg.type === 'filter-save') {
      moderation.setWords(String(msg.words ?? '').slice(0, 4000));
      broadcast(modMsg(), true);
      send(ws, { type: 'dj-ok', action: msg.type });
    }
    else if ((msg.type === 'account-save' || msg.type === 'account-remove') && ws.head) {
      if (msg.type === 'account-save') {
        const name = clean(msg.name, 24);
        const before = accounts.names().find(a => a.name.toLowerCase() === name.toLowerCase());
        const error = accounts.set(name, String(msg.password ?? '').slice(0, 200));
        if (error) return send(ws, { type: 'account-msg', text: error });
        if (before) kick(before.id);
        send(ws, { type: 'account-msg', text: `${name} kan nu inloggen.`, ok: true });
      } else {
        accounts.remove(String(msg.id));
        kick(String(msg.id));
      }
      sendToHead(accountsMsg());
    }
    else if (msg.type === 'top10-delete' || msg.type === 'top10-reset') {
      const chart = msg.chart === 'xmas' ? 'xmas' : 'top10';
      if (msg.type === 'top10-reset') charts[chart].reset(); else charts[chart].remove(msg.id);
      sendChart(chart);
    }
    else if (/^(poll|quiz|scores|shout|schedule|profile|week)-/.test(msg.type)) {
      const error = show.dj(msg, ws.dj, station.status().title);
      if (error) send(ws, { type: 'dj-error', text: error });
      else send(ws, { type: 'dj-ok', action: msg.type });
    }
    else if (msg.type === 'chat-delete') {
      const i = chat.findIndex(m => m.id === msg.id);
      if (i >= 0) chat.splice(i, 1);
      broadcast({ type: 'chat-history', messages: chat });
    }
  });

  ws.on('close', () => { if (station.stopLive(ws)) { show.liveStop(); setTimeout(sendRecordings, 1500); } });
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
