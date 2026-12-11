// Wat luisteraars horen: een live DJ, een herhaling of nonstop muziek.
// Alles is MP3 128 kbit/s, 44,1 kHz stereo, zodat wisselen niet stoort.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Readable } = require('stream');

const BYTES_PER_SEC = 16000;
const MP3_OUT = ['-vn', '-ac', '2', '-ar', '44100', '-b:a', '128k',
  '-f', 'mp3', '-write_xing', '0', '-id3v2_version', '0', '-flush_packets', '1', 'pipe:1'];

const REC_DIR = process.env.REC_DIR || path.join(os.tmpdir(), 'kersfm-opnames');
const MIN_SECONDS = Number(process.env.MIN_REC_SECONDS ?? 60);   // korter bewaren we niet
const MAX_TOTAL = 400 * 1024 * 1024;                              // ongeveer 7 uur
const MAX_ONE = 200 * 1024 * 1024;
const MAX_COUNT = 15;
const AUTODJ = process.env.AUTODJ !== '0';
const MUSIC_DIR = process.env.MUSIC_DIR || '';   // eigen muziek voor nonstop, in plaats van Audius

function ownTracks() {
  try {
    return fs.readdirSync(MUSIC_DIR).filter(f => /\.(mp3|m4a|aac|ogg|wav|flac)$/i.test(f))
      .map(f => ({ file: path.join(MUSIC_DIR, f), name: f.replace(/\.[^.]+$/, '').replace(/_/g, ' ') }));
  } catch { return []; }
}

module.exports = function createStation({ ffmpeg, getAutoTracks, trackStreamUrl, onChange }) {
  const listeners = new Set();
  const history = [];
  let mode = 'off';                 // 'live' | 'replay' | 'auto' | 'off'
  let dj = null, now = { title: '', link: null, image: null }, replayDate = null;
  let burst = [], burstSize = 0;
  let live = null, filler = null, idleTimer = null;
  let replayIndex = 0;

  // ---------- opnames ----------
  fs.mkdirSync(REC_DIR, { recursive: true });
  const indexFile = path.join(REC_DIR, 'index.json');
  const fileOf = r => path.join(REC_DIR, `${r.id}.mp3`);
  let recordings = [];
  try { recordings = JSON.parse(fs.readFileSync(indexFile, 'utf8')).filter(r => fs.existsSync(fileOf(r))); } catch {}

  function saveIndex() {
    try { fs.writeFileSync(indexFile, JSON.stringify(recordings)); } catch (e) { console.error('Opnamelijst niet bewaard:', e.message); }
  }
  function remove(rec) { fs.rm(fileOf(rec), { force: true }, () => {}); }
  function prune() {
    let total = recordings.reduce((sum, r) => sum + r.bytes, 0);
    while (recordings.length > MAX_COUNT || (total > MAX_TOTAL && recordings.length > 1)) {
      const old = recordings.shift();
      total -= old.bytes;
      remove(old);
    }
  }

  // ---------- uitsturen ----------
  function output(chunk) {
    burst.push(chunk);
    burstSize += chunk.length;
    while (burstSize > 48 * 1024 && burst.length > 1) burstSize -= burst.shift().length;
    for (const res of listeners) {
      if (res.writableLength > 1024 * 1024) res.destroy();   // te trage verbinding
      else res.write(chunk);
    }
  }

  function setNow(info) {
    const next = { title: info.title || '', link: info.link || null, image: info.image || null };
    if (next.title === now.title && next.image === now.image) return;
    now = next;
    if (next.title && next.title !== history[0]?.title) {
      history.unshift({ ...next, time: Date.now() });
      history.length = Math.min(history.length, 10);
    }
    onChange();
  }

  function reset(nextMode) {
    mode = nextMode;
    dj = null;
    replayDate = null;
    now = { title: '', link: null, image: null };
    burst = [];
    burstSize = 0;
  }

  // ---------- herhaling en nonstop ----------
  const hasFiller = () => recordings.length > 0 || AUTODJ;

  function stopFiller() {
    clearTimeout(idleTimer);
    if (!filler) return;
    filler.stop();
    filler = null;
  }

  function startFiller() {
    if (live || filler || !listeners.size) return;
    if (recordings.length) return startReplay();
    if (AUTODJ) return startAuto();
    reset('off');
    for (const res of listeners) res.end();
    listeners.clear();
    onChange();
  }

  function startReplay() {
    // nieuwste eerst, daarna steeds ouder en dan weer opnieuw
    const rec = recordings[recordings.length - 1 - (replayIndex % recordings.length)];
    reset('replay');
    dj = rec.dj;
    replayDate = rec.start;
    let fd;
    try { fd = fs.openSync(fileOf(rec), 'r'); } catch {
      recordings = recordings.filter(r => r !== rec);
      saveIndex();
      return startFiller();
    }
    let pos = 0;
    const t0 = Date.now();
    const tick = () => {
      const target = Math.min(rec.bytes, Math.floor((Date.now() - t0) / 1000 * BYTES_PER_SEC) + 32000);
      if (target > pos) {
        const buf = Buffer.alloc(target - pos);
        const read = fs.readSync(fd, buf, 0, buf.length, pos);
        pos += read;
        if (read) output(buf.subarray(0, read));
        if (!read) pos = rec.bytes;
      }
      const track = [...rec.tracks].reverse().find(t => t.at <= pos);
      if (track) setNow(track);
      if (pos >= rec.bytes) {
        replayIndex++;
        stopFiller();
        startFiller();
      }
    };
    const timer = setInterval(tick, 250);
    filler = { rec, stop: () => { clearInterval(timer); fs.close(fd, () => {}); } };
    onChange();
  }

  function startAuto() {
    reset('auto');
    const abort = new AbortController();
    let proc = null, retry = null, stopped = false, queue = [];
    const again = ms => { if (!stopped) retry = setTimeout(next, ms); };
    async function next() {
      if (stopped) return;
      try {
        if (!queue.length) {
          const found = MUSIC_DIR ? ownTracks() : await getAutoTracks();
          queue = found.keepOrder ? found : found.sort(() => Math.random() - 0.5);
        }
        const track = queue.shift();
        if (!track) return again(30000);
        let body = null;
        if (!track.file) {
          const r = await fetch(trackStreamUrl(track.id), { signal: abort.signal });
          if (!r.ok) return again(3000);
          body = Readable.fromWeb(r.body);
        }
        if (stopped) return;
        const child = proc = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-re', '-i', track.file || 'pipe:0', ...MP3_OUT]);
        child.stdin.on('error', () => {});
        if (body) {
          body.on('error', () => child.stdin.destroy());
          body.pipe(child.stdin);
        }
        let bytes = 0;
        child.stdout.on('data', c => { if (!stopped) { bytes += c.length; output(c); } });
        child.stderr.on('data', () => {});
        child.on('error', () => {});
        child.on('close', () => { body?.destroy(); again(bytes ? 0 : 3000); });
        setNow(track.file ? { title: track.name } : { title: `${track.artist} - ${track.title}`, link: track.link, image: track.image });
      } catch (err) {
        if (!stopped) console.error('Nonstop muziek lukt nu niet:', err.message);
        again(10000);
      }
    }
    filler = { stop: () => { stopped = true; clearTimeout(retry); abort.abort(); proc?.kill('SIGKILL'); } };
    onChange();
    next();
  }

  // ---------- live ----------
  function startLive(owner, name) {
    if (live) return `${live.name} is al live.`;
    stopFiller();
    reset('live');
    dj = name;
    const proc = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error',
      '-fflags', 'nobuffer', '-probesize', '32k', '-analyzeduration', '0', '-i', 'pipe:0', ...MP3_OUT]);
    const rec = { id: String(Date.now()), dj: name, start: Date.now(), bytes: 0, tracks: [] };
    const file = fs.createWriteStream(fileOf(rec));
    file.on('error', e => console.error('Opname mislukt:', e.message));
    const session = live = { owner, name, proc, rec, file };
    proc.stdout.on('data', chunk => {
      if (rec.bytes < MAX_ONE) { file.write(chunk); rec.bytes += chunk.length; }
      if (live === session) output(chunk);
    });
    proc.stderr.on('data', d => { if (live === session) console.error('ffmpeg:', d.toString().trim()); });
    proc.stdin.on('error', () => {});
    proc.on('error', err => { console.error('ffmpeg start niet:', err.message); stopLive(owner); });
    proc.on('close', () => {
      stopLive(owner, session);
      file.end(() => {
        if (rec.bytes < MIN_SECONDS * BYTES_PER_SEC || session.discard) return remove(rec);
        recordings.push(rec);
        prune();
        replayIndex = 0;
        saveIndex();
        // stond er al nonstop muziek aan, dan nu de nieuwe herhaling
        if (mode === 'auto') { stopFiller(); startFiller(); }
        onChange();
      });
    });
    onChange();
    return null;
  }

  function stopLive(owner, session = live) {
    if (!session || live !== session || session.owner !== owner) return false;
    live = null;
    session.proc.stdin.end();
    setTimeout(() => session.proc.kill('SIGKILL'), 2000).unref();
    reset('off');
    startFiller();
    onChange();
    return true;
  }

  return {
    startLive,
    stopLive,
    isOwner: ws => live?.owner === ws,
    feed(ws, data) { if (live?.owner === ws && live.proc.stdin.writable) live.proc.stdin.write(data); },
    nowPlaying(info) {
      if (!live) return;
      setNow(info);
      if (info.title) live.rec.tracks.push({ at: live.rec.bytes, title: info.title, link: info.link, image: info.image });
    },
    addListener(res) {
      if (!live && !hasFiller()) return res.status(503).send('KersFM is nu niet live');
      clearTimeout(idleTimer);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'icy-name': 'KersFM' });
      for (const chunk of burst) res.write(chunk);
      listeners.add(res);
      startFiller();
      onChange();
      res.on('close', () => {
        listeners.delete(res);
        if (!listeners.size && !live) {
          idleTimer = setTimeout(() => { stopFiller(); reset('off'); onChange(); }, 20000);
        }
        onChange();
      });
    },
    recordings: () => recordings.map(r => ({ id: r.id, dj: r.dj, start: r.start, seconds: Math.round(r.bytes / BYTES_PER_SEC), tracks: r.tracks.length })).reverse(),
    deleteRecording(id) {
      const rec = recordings.find(r => r.id === id);
      if (!rec) return;
      const playing = filler?.rec === rec;
      if (playing) stopFiller();
      recordings = recordings.filter(r => r !== rec);
      remove(rec);
      saveIndex();
      if (playing) startFiller();
      onChange();
    },
    status: () => ({
      type: 'status', mode, live: mode === 'live', available: !!live || hasFiller(),
      replays: recordings.length, replayDate, dj, ...now, listeners: [...listeners].filter(l => !l.hidden).length, history
    })
  };
};
