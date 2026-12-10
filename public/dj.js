let ctx, musicBus, master, monitor, micGain, micStream, micSource, recorder, output;
let creds = null, isLive = false, token = null;
const queue = [];          // { name, url }
let deck = null;           // wat nu speelt
let autoMix = true;
const FADE = 4;            // seconden overgang

// ---------- verbinding ----------
const link = connect(msg => {
  if (msg.type === 'auth-ok') {
    $('login').hidden = true;
    $('panel').hidden = false;
    token = msg.token;
    if (!$('results').childElementCount) loadFolder().finally(() => search($('search').value.trim()));
  }
  if (msg.type === 'auth-fail') { creds = null; $('loginMsg').textContent = msg.text; $('login').hidden = false; $('panel').hidden = true; }
  if (msg.type === 'status') {
    showBadge(msg.mode);
    $('count').textContent = `🎧 ${msg.listeners}${msg.live ? ' · DJ ' + msg.dj : ''}`;
  }
  if (msg.type === 'live-ok') startRecorder();
  if (msg.type === 'recordings') showRecordings(msg.recordings);
  if (msg.type === 'stopped') stopRecorder('Uitzending gestopt.');
  if (msg.type === 'error') $('liveMsg').textContent = msg.text;
  if (msg.type === 'requests') showRequests(msg.requests);
  if (msg.type === 'chat-history') addChat(msg.messages, true, deleteChat);
  if (msg.type === 'chat') addChat([msg.message], false, deleteChat);
  if (msg.type === 'disconnected' && isLive) stopRecorder('Verbinding kwijt. Klik opnieuw op Ga live.');
}, () => { if (creds) link.send({ type: 'dj-auth', ...creds }); });

function deleteChat(id) { link.send({ type: 'chat-delete', id }); }

$('login').onsubmit = e => {
  e.preventDefault();
  creds = { name: $('djName').value, password: $('password').value };
  setupAudio();
  link.send({ type: 'dj-auth', ...creds });
};

// ---------- geluid ----------
// muziek -> musicBus -> master -> uitzending
//                              -> monitor -> koptelefoon
// microfoon -> micGain -> uitzending (niet naar je eigen koptelefoon)
function setupAudio() {
  if (ctx) return ctx.resume();
  ctx = new AudioContext();
  output = ctx.createMediaStreamDestination();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.ratio.value = 12;
  limiter.connect(output);
  master = ctx.createGain();
  master.connect(limiter);
  monitor = ctx.createGain();
  monitor.gain.value = $('monitorVol').value;
  master.connect(monitor).connect(ctx.destination);
  musicBus = ctx.createGain();
  musicBus.gain.value = $('musicVol').value;
  musicBus.connect(master);
  micGain = ctx.createGain();
  micGain.gain.value = 0;
  micGain.connect(limiter);
}

function ramp(param, value, seconds = 0.3) {
  param.cancelScheduledValues(ctx.currentTime);
  param.setValueAtTime(param.value, ctx.currentTime);
  param.linearRampToValueAtTime(value, ctx.currentTime + seconds);
}
const micOn = () => $('mic').classList.contains('on');
const musicLevel = () => $('musicVol').value * (micOn() ? 0.25 : 1);   // muziek zachter als je praat

$('musicVol').oninput = () => {
  ramp(musicBus.gain, musicLevel(), 0.05);
  if (pcGain) ramp(pcGain.gain, pcLevel(), 0.05);
};
$('micVol').oninput = () => { if (micOn()) ramp(micGain.gain, +$('micVol').value, 0.05); };
$('monitorVol').oninput = () => ramp(monitor.gain, monitorLevel(), 0.05);

$('mic').onclick = async () => {
  const turnOn = !micOn();
  if (turnOn && !micStream) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      $('liveMsg').textContent = 'Geen toegang tot de microfoon. Sta die toe in je browser (werkt alleen via https of localhost).';
      return;
    }
    micSource = ctx.createMediaStreamSource(micStream);
    micSource.connect(micGain);
  }
  $('mic').classList.toggle('on', turnOn);
  if (pcGain) ramp(pcGain.gain, pcLevel(), 0.4);
  $('mic').textContent = turnOn ? '🎙️ Je bent te horen' : '🎙️ Microfoon uit';
  ramp(micGain.gain, turnOn ? +$('micVol').value : 0, 0.15);
  ramp(musicBus.gain, musicLevel(), 0.4);
};

// ---------- PC-audio (tabblad of hele computer) ----------
let pcStream = null, pcSource = null, pcGain = null, pcWholePc = false;
const pcLevel = () => +musicLevel();
// bij geluid van de hele pc zou je eigen meeluisteren dubbel de uitzending in gaan
const monitorLevel = () => pcWholePc ? 0 : +$('monitorVol').value;

function stopPc(text = 'PC-audio staat uit.') {
  if (!pcStream) return;
  pcStream.getTracks().forEach(t => t.stop());
  pcSource.disconnect();
  pcGain.disconnect();
  pcStream = pcSource = pcGain = null;
  pcWholePc = false;
  ramp(monitor.gain, monitorLevel());
  $('pc').classList.remove('on');
  $('pc').textContent = '🖥️ PC-audio kiezen';
  $('pcTitle').hidden = true;
  $('pcMsg').textContent = text;
  sendTitle();
}

$('pc').onclick = async () => {
  setupAudio();
  if (pcStream) return stopPc();
  if (!navigator.mediaDevices?.getDisplayMedia) {
    $('pcMsg').textContent = 'Dit werkt alleen in Chrome of Edge op een computer, via https of localhost.';
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include',
      selfBrowserSurface: 'exclude'
    });
  } catch { return; }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach(t => t.stop());
    $('pcMsg').textContent = 'Er kwam geen geluid mee. Kies opnieuw en vink "audio delen" aan (los venster geeft vaak geen geluid: kies het hele scherm).';
    return;
  }
  pcStream = stream;
  pcWholePc = stream.getVideoTracks()[0]?.getSettings().displaySurface === 'monitor';
  pcSource = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  pcGain = ctx.createGain();
  pcGain.gain.value = pcLevel();
  pcSource.connect(pcGain).connect(output);   // alleen de uitzending in, niet terug naar je speakers
  stream.getTracks().forEach(t => t.onended = () => stopPc());
  ramp(monitor.gain, monitorLevel());
  $('pc').classList.add('on');
  $('pc').textContent = '🖥️ PC-audio aan (klik om te stoppen)';
  $('pcTitle').hidden = false;
  $('pcMsg').textContent = pcWholePc
    ? 'Alles wat je pc afspeelt gaat de uitzending in, ook meldingen. Zet die uit.'
    : 'Het geluid van het gekozen venster gaat de uitzending in.';
  sendTitle();
};
$('pcTitle').onchange = () => sendTitle();

// ---------- uitzenden ----------
$('goLive').onclick = () => {
  setupAudio();
  if (isLive) return link.send({ type: 'live-stop' });
  link.send({ type: 'live-start' });
};

function startRecorder() {
  const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  recorder = new MediaRecorder(output.stream, { mimeType, audioBitsPerSecond: 192000 });
  recorder.ondataavailable = e => {
    if (e.data.size && link.ws.readyState === 1) link.ws.send(e.data);
  };
  recorder.start(250);
  isLive = true;
  $('goLive').textContent = '⏹ Stop uitzending';
  $('liveMsg').textContent = 'Je bent LIVE. Laat dit tabblad open.';
  sendTitle();
}
function stopRecorder(text) {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  recorder = null;
  isLive = false;
  $('goLive').textContent = '🔴 Ga live';
  $('liveMsg').textContent = text;
}
function sendTitle() {
  if (isLive) {
    const playing = deck && !deck.audio.paused;
    if (!playing && pcStream) return link.send({ type: 'now-playing', title: $('pcTitle').value });
    link.send({ type: 'now-playing', title: playing ? deck.name : '', link: playing ? deck.link : null, image: playing ? deck.image : null });
  }
}
window.addEventListener('beforeunload', e => { if (isLive) e.preventDefault(); });

// ---------- playlist en decks ----------
function addFiles(files) {
  for (const f of files) {
    if (!f.type.startsWith('audio/') && !/\.(mp3|m4a|aac|ogg|wav|flac)$/i.test(f.name)) continue;
    queue.push({ name: f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '), url: URL.createObjectURL(f) });
  }
  showQueue();
}
$('files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
const drop = $('drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());

function showQueue() {
  const btn = (textContent, title, onclick) => el('button', { className: 'small', textContent, title, onclick });
  $('queue').replaceChildren(...queue.map((t, i) => el('li', {},
    el('span', { className: 'grow', textContent: t.name }),
    btn('▶', 'Nu draaien', () => { queue.splice(i, 1); play(t); }),
    btn('↑', 'Omhoog', () => { if (i) { [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]]; showQueue(); } }),
    btn('✕', 'Verwijder', () => { queue.splice(i, 1); URL.revokeObjectURL(t.url); showQueue(); }))));
}

function release(d, seconds) {
  d.done = true;
  ramp(d.gain.gain, 0, seconds);
  setTimeout(() => {
    d.audio.pause();
    d.source.disconnect();
    d.gain.disconnect();
    URL.revokeObjectURL(d.url);
  }, seconds * 1000 + 100);
}

async function play(track) {
  setupAudio();
  if (deck) deck.done = true;   // niet nog een keer automatisch doorschakelen
  if (track.handle) {
    try {
      track = { name: track.name, url: URL.createObjectURL(await track.handle.getFile()) };
    } catch {
      $('liveMsg').textContent = `"${track.name}" staat niet meer in je map.`;
      return nextTrack();
    }
  }
  // na een herstart van de server hoort er een nieuw token bij
  const audio = new Audio(track.id ? `/api/track/${track.id}?token=${token}` : track.url);
  const source = ctx.createMediaElementSource(audio);
  const gain = ctx.createGain();
  source.connect(gain).connect(musicBus);
  const d = { ...track, audio, source, gain, done: false };

  const fade = deck && !deck.audio.paused ? FADE : 0.05;
  if (deck) release(deck, fade);
  deck = d;
  gain.gain.value = 0;
  ramp(gain.gain, 1, fade);

  audio.ontimeupdate = () => {
    if (d !== deck) return;
    const left = audio.duration - audio.currentTime;
    $('progress').firstElementChild.style.width = `${(audio.currentTime / audio.duration) * 100 || 0}%`;
    $('time').textContent = `${clock(audio.currentTime)} / ${clock(audio.duration)}`;
    if (autoMix && !d.done && queue.length && left < FADE && audio.duration > FADE * 2) nextTrack();
  };
  audio.onended = () => { if (d === deck && !d.done && autoMix && queue.length) nextTrack(); else if (d === deck) update(); };
  audio.onplay = audio.onpause = () => { if (d === deck) update(); };
  audio.onerror = () => {
    $('liveMsg').textContent = `Kan "${d.name}" niet afspelen.`;
    if (d === deck && autoMix) nextTrack();
  };
  audio.play().catch(() => {});
  $('current').textContent = track.name;
  $('cover').hidden = !d.image;
  $('cover').onerror = () => { $('cover').hidden = true; };
  if (d.image) $('cover').src = d.image;
  showQueue();
}

function update() {
  const playing = deck && !deck.audio.paused && !deck.audio.ended;
  $('playPause').textContent = playing ? '⏸ Pauze' : '▶ Start';
  sendTitle();
}
function nextTrack() { if (queue.length) play(queue.shift()); }
const clock = s => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';

$('playPause').onclick = () => {
  setupAudio();
  if (!deck || deck.audio.ended) return nextTrack();
  deck.audio.paused ? deck.audio.play() : deck.audio.pause();
};
$('next').onclick = nextTrack;
$('progress').onclick = e => {
  if (!deck || !isFinite(deck.audio.duration)) return;
  const box = $('progress').getBoundingClientRect();
  deck.audio.currentTime = deck.audio.duration * (e.clientX - box.left) / box.width;
};
$('auto').onclick = () => {
  autoMix = !autoMix;
  $('auto').classList.toggle('on', autoMix);
  $('auto').textContent = autoMix ? 'Automatisch mixen aan' : 'Automatisch mixen uit';
};

// ---------- eigen muziekmap (blijft op de computer van de DJ) ----------
let library = [], folder = null;

function store(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('kersfm', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('s');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = action(open.result.transaction('s', mode).objectStore('s'));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });
}
async function scan(dir, found = []) {
  for await (const entry of dir.values()) {
    if (entry.kind === 'directory') await scan(entry, found);
    else if (/\.(mp3|m4a|aac|ogg|wav|flac)$/i.test(entry.name)) {
      found.push({ name: entry.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '), handle: entry });
    }
  }
  return found;
}
async function useFolder() {
  $('folderMsg').textContent = 'Map lezen...';
  try {
    library = (await scan(folder)).sort((a, b) => a.name.localeCompare(b.name));
    $('folderMsg').textContent = `${library.length} nummers in "${folder.name}"`;
    $('folder').textContent = '📁 Andere map';
  } catch {
    $('folderMsg').textContent = 'Die map kan niet gelezen worden. Kies hem opnieuw.';
    folder = null;
  }
}
async function loadFolder() {
  if (!window.showDirectoryPicker) {
    $('folder').hidden = true;
    $('folderMsg').textContent = 'Een muziekmap kiezen werkt alleen in Chrome of Edge op een computer.';
    return;
  }
  try { folder = await store('readonly', s => s.get('folder')); } catch { folder = null; }
  if (!folder) return;
  if (await folder.queryPermission() === 'granted') return useFolder();
  $('folder').textContent = `📁 Open "${folder.name}" weer`;
}
$('folder').onclick = async () => {
  try {
    // bewaarde map: de browser vraagt alleen even opnieuw toestemming
    if (!folder || library.length || await folder.requestPermission() !== 'granted') {
      folder = await showDirectoryPicker();
    }
  } catch { return; }
  try { await store('readwrite', s => s.put(folder, 'folder')); } catch {}
  await useFolder();
  search($('search').value.trim());
};
function ownMatches(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return library.filter(t => words.every(w => t.name.toLowerCase().includes(w))).slice(0, 50);
}
function ownLine(t) {
  return el('li', {},
    el('span', { className: 'grow', textContent: '💿 ' + t.name }),
    el('button', { className: 'small', textContent: '▶', title: 'Nu draaien', onclick: () => play({ ...t }) }),
    el('button', { className: 'small', textContent: '➕', title: 'Zet in playlist', onclick: () => { queue.push({ ...t }); showQueue(); } }));
}

// ---------- zoeken ----------
let searchNr = 0;
async function search(q) {
  const nr = ++searchNr;
  const own = ownMatches(q).map(ownLine);
  $('results').replaceChildren(...own);          // eigen nummers staan er meteen
  $('searchMsg').textContent = 'Zoeken...';
  try {
    const r = await fetch(`/api/search?token=${token}&q=${encodeURIComponent(q)}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    if (nr !== searchNr) return;
    $('searchMsg').textContent = !data.length && !own.length ? 'Niks gevonden.' : q || own.length ? '' : 'Nu populair:';
    $('results').replaceChildren(...own, ...data.map(resultLine));
  } catch {
    if (nr === searchNr) $('searchMsg').textContent = 'Zoeken lukt nu niet. Probeer het zo nog eens.';
  }
}
function resultLine(t) {
  const track = () => ({ id: t.id, name: `${t.artist} - ${t.title}`, link: t.link, image: t.image });
  const li = el('li', {});
  if (t.image && t.image.startsWith('https://')) li.append(el('img', { src: t.image, alt: '', onerror: e => e.target.remove() }));
  li.append(
    el('span', { className: 'grow' }, el('div', { textContent: t.title }), el('div', { className: 'muted', textContent: `${t.artist} · ${clock(t.duration)}` })),
    el('button', { className: 'small', textContent: '▶', title: 'Nu draaien', onclick: () => play(track()) }),
    el('button', { className: 'small', textContent: '➕', title: 'Zet in playlist', onclick: () => { queue.push(track()); showQueue(); } }));
  return li;
}
$('searchForm').onsubmit = e => { e.preventDefault(); search($('search').value.trim()); };

// ---------- jingles (zelf gemaakt met de browser, dus rechtenvrij) ----------
function tone(freq, start, length, type = 'triangle', volume = 0.3, endFreq) {
  const osc = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + start;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + length);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(volume, t + 0.02);
  g.gain.linearRampToValueAtTime(0, t + length);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + length);
}
const jingles = {
  kers: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.14, i === 3 ? 0.7 : 0.2)),
  air: () => [0, 0.22, 0.44].forEach(s => [440, 554].forEach(f => tone(f, s, s > 0.4 ? 0.7 : 0.16, 'sawtooth', 0.18))),
  swoosh: () => tone(150, 0, 0.8, 'sawtooth', 0.2, 2400)
};
document.querySelectorAll('[data-jingle]').forEach(b => b.onclick = () => { setupAudio(); jingles[b.dataset.jingle](); });

$('jingleFile').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  setupAudio();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    $('ownJingles').append(el('button', {
      textContent: file.name.replace(/\.[^.]+$/, ''),
      onclick: () => { const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(master); s.start(); }
    }));
  } catch { $('liveMsg').textContent = 'Dat jinglebestand kan niet gelezen worden.'; }
};

// ---------- herhalingen ----------
function showRecordings(list) {
  if (!list.length) return $('recordings').replaceChildren(el('li', { className: 'muted', textContent: 'Nog geen opnames' }));
  $('recordings').replaceChildren(...list.map(r => el('li', {},
    el('span', { className: 'grow' },
      el('div', { textContent: `DJ ${r.dj}` }),
      el('div', { className: 'muted', textContent: `${new Date(r.start).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${clock(r.seconds)}` })),
    el('button', { className: 'small', textContent: '🗑️', title: 'Verwijder opname',
      onclick: () => { if (confirm('Deze opname verwijderen?')) link.send({ type: 'recording-delete', id: r.id }); } }))));
}

// ---------- verzoekjes en chat ----------
function showRequests(list) {
  if (!list.length) return $('requests').replaceChildren(el('li', { className: 'muted', textContent: 'Nog geen verzoekjes' }));
  $('requests').replaceChildren(...list.map(r => {
    const info = el('span', { className: 'grow' }, el('div', { textContent: r.text }), el('div', { className: 'muted', textContent: `van ${r.name}` }));
    if (r.url) info.append(el('a', { href: r.url, target: '_blank', rel: 'noopener', textContent: 'Bekijk op Spotify' }));
    const li = el('li', {});
    if (r.image && r.image.startsWith('https://')) li.append(el('img', { src: r.image, alt: '' }));
    li.append(info, el('button', { className: 'small', textContent: '🔍', title: 'Zoek dit nummer', onclick: () => {
      $('search').value = r.text;
      search(r.text);
      $('search').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } }), el('button', { className: 'small', textContent: '✓', title: 'Gedraaid', onclick: () => link.send({ type: 'request-done', id: r.id }) }));
    return li;
  }));
}
$('spotifyForm').onsubmit = e => {
  e.preventDefault();
  if (link.send({ type: 'request', text: $('spotifyLink').value })) $('spotifyLink').value = '';
};
$('chatForm').onsubmit = e => {
  e.preventDefault();
  if (link.send({ type: 'chat', text: $('message').value })) $('message').value = '';
};
