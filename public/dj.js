let ctx, musicBus, master, monitor, micGain, micStream, micSource, recorder, output;
let creds = null, isLive = false, token = null;
const queue = [];          // { name, url }
const decks = { A: null, B: null };
let outMeter, micMeter;
let autoMix = true;
const FADE = 4;            // seconden overgang

// ---------- verbinding ----------
const link = connect(msg => {
  if (msg.type === 'auth-ok') {
    $('login').hidden = true;
    $('panel').hidden = false;
    token = msg.token;
    link.send({ type: 'hello' });
    if (!$('results').childElementCount) loadFolder().finally(() => search($('search').value.trim()));
  }
  if (msg.type === 'auth-fail') { creds = null; $('loginMsg').textContent = msg.text; $('login').hidden = false; $('panel').hidden = true; }
  if (msg.type === 'status') {
    showBadge(msg.mode);
    $('count').textContent = `🎧 ${msg.listeners}${msg.live ? ' · DJ ' + msg.dj : ''}`;
  }
  onLayout(msg);
  if (msg.type === 'live-ok') startRecorder();
  if (msg.type === 'recordings') showRecordings(msg.recordings);
  if (msg.type === 'top10') showTop(msg.chart, msg.songs);
  onDjExtra(msg);
  onUi(msg);
  if (msg.type === 'stopped') stopRecorder('Uitzending gestopt.');
  if (msg.type === 'error') $('liveMsg').textContent = msg.text;
  if (msg.type === 'requests') showRequests(msg.requests);
  if (msg.type === 'chat-history') addChat(msg.messages, true, deleteChat, blockChat);
  if (msg.type === 'chat') addChat([msg.message], false, deleteChat, blockChat);
  if (msg.type === 'disconnected' && isLive) stopRecorder('Verbinding kwijt. Klik opnieuw op Ga live.');
}, () => { if (creds) link.send({ type: 'dj-auth', ...creds }); });

function deleteChat(id) { link.send({ type: 'chat-delete', id }); }
function blockChat(m) { if (confirm(`${m.name} 15 minuten blokkeren?`)) link.send({ type: 'chat-block', id: m.id }); }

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
  outMeter = ctx.createAnalyser();
  micMeter = ctx.createAnalyser();
  limiter.connect(outMeter);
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

async function openMic() {
  setupAudio();
  if (micStream) return true;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    $('liveMsg').textContent = 'Geen toegang tot de microfoon. Sta die toe in je browser (werkt alleen via https of localhost).';
    return false;
  }
  micSource = ctx.createMediaStreamSource(micStream);
  micSource.connect(micGain);
  micSource.connect(micMeter);
  return true;
}
let micWanted = false;
async function setMic(turnOn) {
  micWanted = turnOn;
  if (turnOn && !await openMic()) return;
  if (turnOn !== micWanted || !ctx) return;   // knop alweer losgelaten
  $('mic').classList.toggle('on', turnOn);
  $('mic').textContent = turnOn ? '🎙️ Je bent te horen' : '🎙️ Microfoon uit';
  if (pcGain) ramp(pcGain.gain, pcLevel(), 0.4);
  ramp(micGain.gain, turnOn ? +$('micVol').value : 0, 0.15);
  ramp(musicBus.gain, musicLevel(), 0.4);
}
$('mic').onclick = () => setMic(!micOn());

// praatknop: alleen aan zolang je hem inhoudt
let talking = false;
function talk(on) {
  if (on === talking) return;
  talking = on;
  $('talk').classList.toggle('on', on);
  setMic(on);
}
$('talk').onpointerdown = e => { $('talk').setPointerCapture(e.pointerId); talk(true); };
$('talk').onpointerup = $('talk').onpointercancel = $('talk').onlostpointercapture = () => talk(false);
$('talk').oncontextmenu = e => e.preventDefault();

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
  update();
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
  pcGain.connect(outMeter);
  stream.getTracks().forEach(t => t.onended = () => stopPc());
  ramp(monitor.gain, monitorLevel());
  $('pc').classList.add('on');
  $('pc').textContent = '🖥️ PC-audio aan (klik om te stoppen)';
  $('pcTitle').hidden = false;
  $('pcMsg').textContent = pcWholePc
    ? 'Alles wat je pc afspeelt gaat de uitzending in, ook meldingen. Zet die uit.'
    : 'Het geluid van het gekozen venster gaat de uitzending in.';
  update();
};
$('pcTitle').onchange = () => sendTitle();

// ---------- uitzenden ----------
$('goLive').onclick = () => {
  setupAudio();
  if (isLive) return link.send({ type: 'live-stop' });
  showCheck();
};

function startRecorder() {
  const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  recorder = new MediaRecorder(output.stream, { mimeType, audioBitsPerSecond: 192000 });
  recorder.ondataavailable = e => {
    if (e.data.size && link.ws.readyState === 1) link.ws.send(e.data);
  };
  recorder.start(250);
  isLive = true;
  liveSince = Date.now();
  sentTitle = null;
  $('goLive').textContent = '⏹ Stop uitzending';
  $('liveMsg').textContent = 'Je bent LIVE. Laat dit tabblad open.';
  sendTitle();
}
function stopRecorder(text) {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  recorder = null;
  isLive = false;
  liveSince = 0;
  $('goLive').textContent = '🔴 Ga live';
  $('liveMsg').textContent = text;
}
let sentTitle = null;
function sendTitle() {
  if (!isLive) return;
  const d = activeDeck();
  const playing = d && !d.audio.paused && !d.audio.ended;
  if (!playing && pcStream) return sentTitle = null, link.send({ type: 'now-playing', title: $('pcTitle').value });
  const info = { type: 'now-playing', title: playing ? d.name : '', link: playing ? d.link : null, image: playing ? d.image : null };
  if (info.title === sentTitle) return;   // niet steeds hetzelfde sturen
  sentTitle = info.title;
  link.send(info);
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

let dragged = null;
function showQueue() {
  const btn = (textContent, title, onclick) => el('button', { className: 'small', textContent, title, onclick });
  if (!queue.length) return $('queue').replaceChildren(el('li', { className: 'muted', textContent: 'Leeg. Zet nummers erin met ➕.' }));
  $('queue').replaceChildren(...queue.map((t, i) => {
    const li = el('li', { draggable: true },
      el('span', { className: 'grip', textContent: '⠿' }),
      el('span', { className: 'grow', textContent: t.name }),
      btn('▶', 'Nu draaien', () => { queue.splice(i, 1); play(t); }),
      btn('↑', 'Omhoog', () => moveQueue(i, i - 1)),
      btn('✕', 'Verwijder', () => { queue.splice(i, 1); showQueue(); }));
    li.ondragstart = e => { dragged = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.name); };
    li.ondragend = () => { dragged = null; };
    li.ondragover = e => e.preventDefault();
    li.ondrop = e => { e.preventDefault(); if (dragged !== null) moveQueue(dragged, i); };
    return li;
  }));
}
function moveQueue(from, to) {
  if (to < 0 || to >= queue.length || from === to) return;
  queue.splice(to, 0, ...queue.splice(from, 1));
  showQueue();
}

// ---------- twee decks met crossfader ----------
const other = k => k === 'A' ? 'B' : 'A';
const isPlaying = d => !!d && !d.audio.paused && !d.audio.ended;
const clock = s => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
const part = (k, name) => $('deck' + k).querySelector('.' + name);
let fading = null;

// welk deck horen de luisteraars het meest
function activeKey() {
  const a = isPlaying(decks.A), b = isPlaying(decks.B);
  if (a !== b) return a ? 'A' : 'B';
  return +$('cross').value < 0.5 ? 'A' : 'B';
}
const activeDeck = () => decks[activeKey()];

function applyCross() {
  const x = +$('cross').value;
  if (decks.A) decks.A.gain.gain.value = Math.cos(x * Math.PI / 2);
  if (decks.B) decks.B.gain.gain.value = Math.sin(x * Math.PI / 2);
}
function stopFade() { clearInterval(fading); fading = null; }
function crossTo(k, seconds) {
  stopFade();
  const from = +$('cross').value, to = k === 'A' ? 0 : 1, start = Date.now();
  const step = () => {
    const p = seconds ? Math.min(1, (Date.now() - start) / 1000 / seconds) : 1;
    const before = activeKey();
    $('cross').value = from + (to - from) * p;
    applyCross();
    if (activeKey() !== before) update();   // halverwege wisselt wat de luisteraars horen
    if (p < 1) return;
    stopFade();
    const old = decks[other(k)];
    if (old && isPlaying(old)) old.audio.pause();
    update();
  };
  fading = setInterval(step, 50);
  step();
}
$('cross').oninput = () => { stopFade(); applyCross(); update(); };

function unload(k) {
  const d = decks[k];
  if (!d) return;
  decks[k] = null;
  d.audio.onpause = d.audio.onerror = d.audio.onended = d.audio.ontimeupdate = null;
  d.audio.pause();
  d.source.disconnect();
  d.gain.disconnect();
  if (d.fromFolder) URL.revokeObjectURL(d.url);
  showDeck(k);
}

const loading = { A: 0, B: 0 };
async function load(k, track) {
  setupAudio();
  const nr = ++loading[k];
  if (track.handle) {
    try {
      if (await track.handle.queryPermission() !== 'granted') await track.handle.requestPermission();
      track = { name: track.name, url: URL.createObjectURL(await track.handle.getFile()), fromFolder: true };
    } catch {
      $('liveMsg').textContent = `"${track.name}" kan niet geopend worden. Staat het nog in je map?`;
      return null;
    }
  }
  if (nr !== loading[k]) return null;   // intussen is er iets anders geladen
  unload(k);
  // na een herstart van de server hoort er een nieuw token bij
  const audio = new Audio(track.id ? `/api/track/${track.id}?token=${token}` : track.url);
  audio.preload = 'auto';
  const source = ctx.createMediaElementSource(audio);
  const gain = ctx.createGain();
  source.connect(gain).connect(musicBus);
  const d = decks[k] = { ...track, audio, source, gain, mixed: false };
  applyCross();

  audio.ontimeupdate = audio.onloadedmetadata = () => {
    showTime(k);
    const left = audio.duration - audio.currentTime;
    if (autoMix && !d.mixed && !audio.paused && k === activeKey() && left < FADE && audio.duration > FADE * 2) {
      d.mixed = true;
      mixNext(k);
    }
  };
  audio.onplay = audio.onpause = () => { showDeck(k); update(); };
  audio.onended = () => { showDeck(k); if (autoMix && !d.mixed) { d.mixed = true; mixNext(k); } update(); };
  audio.onerror = () => {
    $('liveMsg').textContent = `Kan "${d.name}" niet afspelen.`;
    unload(k);
    if (autoMix) nextTrack();
  };
  showDeck(k);
  update();
  return d;
}

// start dit deck en schuif ernaartoe
function start(k, seconds = FADE) {
  const d = decks[k];
  if (!d) return;
  setupAudio();
  if (d.audio.ended) d.audio.currentTime = 0;
  d.mixed = false;
  const overlap = isPlaying(decks[other(k)]) ? seconds : 0;
  d.audio.play().catch(() => {});
  crossTo(k, overlap);
}
// nummer meteen draaien: op het deck dat niet te horen is
async function play(track) {
  const k = isPlaying(activeDeck()) ? other(activeKey()) : activeKey();
  if (await load(k, track)) start(k);
}
// klaarzetten zonder te starten
function cue(track) {
  const k = isPlaying(activeDeck()) ? other(activeKey()) : (decks.A ? 'B' : 'A');
  load(k, track);
}
// automatisch overmengen: eerst wat klaarstaat, anders de playlist
async function mixNext(from) {
  const k = other(from);
  const ready = decks[k] && !decks[k].audio.ended && decks[k].audio.currentTime === 0;
  if (!ready) {
    if (!queue.length) return;
    const track = queue.shift();
    showQueue();
    if (!await load(k, track)) return;
  }
  start(k);
}
function nextTrack() { mixNext(activeKey()); }

function showTime(k) {
  const d = decks[k];
  const duration = d?.audio.duration, now = d?.audio.currentTime || 0;
  const left = isFinite(duration) ? duration - now : null;
  part(k, 'dprogress').firstElementChild.style.width = `${left === null ? 0 : now / duration * 100}%`;
  part(k, 'dtime').textContent = `${clock(now)} / ${clock(duration)}`;
  part(k, 'dleft').textContent = left === null ? '–:––' : `-${clock(left)}`;
  const warn = left !== null && left <= 15 && isPlaying(d);
  $('deck' + k).classList.toggle('warn', warn);
  if (k === activeKey()) {
    $('barLeft').textContent = isPlaying(d) && left !== null ? `nog ${clock(left)}` : '';
    $('barLeft').classList.toggle('warn', warn);
  }
}
function showDeck(k) {
  const d = decks[k];
  part(k, 'dtitle').textContent = d ? d.name : 'Niks geladen';
  const cover = part(k, 'dcover');
  cover.hidden = !d?.image;
  cover.onerror = () => { cover.hidden = true; };
  if (d?.image) cover.src = d.image;
  part(k, 'dplay').textContent = isPlaying(d) ? '⏸ Pauze' : '▶ Start';
  showTime(k);
}
function update() {
  const key = activeKey(), d = decks[key];
  for (const k of ['A', 'B']) {
    const label = !decks[k] ? 'leeg' : isPlaying(decks[k]) ? (k === key ? 'te horen' : 'mengt') : 'klaar';
    part(k, 'onair').textContent = label;
    part(k, 'onair').classList.toggle('air', label === 'te horen');
  }
  $('barTitle').textContent = isPlaying(d) ? d.name : pcStream ? 'PC-audio' : 'Niks aan het draaien';
  if (!isPlaying(d)) $('barLeft').textContent = '';
  sendTitle();
}

for (const k of ['A', 'B']) {
  part(k, 'dplay').onclick = async () => {
    setupAudio();
    if (!decks[k]) {
      if (!queue.length) return;
      const track = queue.shift();
      showQueue();
      if (!await load(k, track)) return;
    }
    if (isPlaying(decks[k])) { stopFade(); decks[k].audio.pause(); }
    else if (isPlaying(decks[other(k)])) { decks[k].audio.play().catch(() => {}); }   // zelf mengen met de fader
    else start(k);
  };
  part(k, 'dload').onclick = () => {
    if (!queue.length) { $('liveMsg').textContent = 'De playlist is leeg.'; return; }
    if (isPlaying(decks[k]) && !isPlaying(decks[other(k)])) { $('liveMsg').textContent = `Deck ${k} is te horen. Laad op het andere deck.`; return; }
    load(k, queue.shift());
    showQueue();
  };
  part(k, 'deject').onclick = () => {
    if (isPlaying(decks[k]) && !confirm(`Deck ${k} speelt nu. Toch leegmaken?`)) return;
    loading[k]++;
    unload(k);
    update();
  };
  part(k, 'dprogress').onclick = e => {
    const d = decks[k];
    if (!d || !isFinite(d.audio.duration)) return;
    const box = e.currentTarget.getBoundingClientRect();
    d.audio.currentTime = d.audio.duration * (e.clientX - box.left) / box.width;
  };
}
$('fadeNow').onclick = () => {
  const from = activeKey(), to = other(from);
  if (decks[to] && !decks[to].audio.ended) return start(to);
  mixNext(from);
};
$('auto').onclick = () => {
  autoMix = !autoMix;
  $('auto').classList.toggle('on', autoMix);
  $('auto').textContent = autoMix ? 'Automatisch mixen aan' : 'Automatisch mixen uit';
};
showQueue();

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
    el('button', { className: 'small', textContent: '⤵', title: 'Klaarzetten op het andere deck', onclick: () => cue({ ...t }) }),
    el('button', { className: 'small', textContent: '➕', title: 'Zet in playlist', onclick: () => { queue.push({ ...t }); showQueue(); } }));
}

// ---------- bewaren in de muziekmap ----------
const saving = new Set();
const fileName = text => text.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120) || 'nummer';
// de eerste bytes zeggen wat voor bestand het echt is
async function extensionOf(blob) {
  const head = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  if (head.startsWith('RIFF')) return 'wav';
  if (head.startsWith('fLaC')) return 'flac';
  if (head.startsWith('OggS')) return 'ogg';
  if (head.slice(4, 8) === 'ftyp') return 'm4a';
  return 'mp3';
}

async function saveTrack(t) {
  const name = fileName(`${t.artist} - ${t.title}`);
  if (saving.has(t.id)) return;
  if (library.some(x => x.name === name.replace(/_/g, ' '))) { $('saveMsg').textContent = `"${name}" staat al in je map.`; return; }
  saving.add(t.id);
  try {
    // toestemming vragen moet meteen na de klik, dus vóór het downloaden
    if (folder && await folder.queryPermission({ mode: 'readwrite' }) !== 'granted'
      && await folder.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Geen toestemming om in je map te schrijven.');
    $('saveMsg').textContent = `"${name}" downloaden...`;
    const r = await fetch(`/api/download/${t.id}?token=${token}`);
    if (!r.ok) throw new Error('Downloaden lukte niet.');
    const blob = await r.blob();
    const file = `${name}.${await extensionOf(blob)}`;
    if (folder) {
      const handle = await folder.getFileHandle(file, { create: true });
      const writer = await handle.createWritable();
      await writer.write(blob);
      await writer.close();
      library.push({ name: name.replace(/_/g, ' '), handle });
      library.sort((a, b) => a.name.localeCompare(b.name));
      $('folderMsg').textContent = `${library.length} nummers in "${folder.name}"`;
      $('saveMsg').textContent = `✓ "${name}" staat in je muziekmap.`;
    } else {
      // geen map gekozen: gewoon naar de downloadmap van de browser
      const url = URL.createObjectURL(blob);
      el('a', { href: url, download: file }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      $('saveMsg').textContent = `✓ "${name}" staat bij je downloads.`;
    }
  } catch (err) {
    $('saveMsg').textContent = err.message;
  } finally {
    saving.delete(t.id);
  }
}
try { $('autoSave').checked = localStorage.getItem('kersfm-bewaar') === '1'; } catch {}
$('autoSave').onchange = () => { try { localStorage.setItem('kersfm-bewaar', $('autoSave').checked ? '1' : '0'); } catch {} };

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
  const track = () => {
    if (t.download && $('autoSave').checked) saveTrack(t);   // meteen ook in de map zetten
    return { id: t.id, name: `${t.artist} - ${t.title}`, link: t.link, image: t.image };
  };
  const li = el('li', {});
  if (t.image && t.image.startsWith('https://')) li.append(el('img', { src: t.image, alt: '', onerror: e => e.target.remove() }));
  li.append(
    el('span', { className: 'grow' }, el('div', { textContent: t.title }), el('div', { className: 'muted', textContent: `${t.artist} · ${clock(t.duration)}` })),
    el('button', { className: 'small', textContent: '▶', title: 'Nu draaien', onclick: () => play(track()) }),
    el('button', { className: 'small', textContent: '⤵', title: 'Klaarzetten op het andere deck', onclick: () => cue(track()) }),
    el('button', { className: 'small', textContent: '➕', title: 'Zet in playlist', onclick: () => { queue.push(track()); showQueue(); } }));
  if (t.download) li.append(el('button', { className: 'small', textContent: '⬇', title: 'Bewaar in je muziekmap (de artiest staat dit toe)', onclick: () => saveTrack(t) }));
  return li;
}
$('searchForm').onsubmit = async e => {
  e.preventDefault();
  const q = $('search').value.trim();
  if (!q.includes('open.spotify.com/')) return search(q);
  // Spotify-link geplakt: alleen de titel ophalen en daarop zoeken
  $('searchMsg').textContent = 'Spotify-link bekijken...';
  try {
    const r = await fetch(`/api/spotify?token=${token}&url=${encodeURIComponent(q)}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    $('search').value = data.title;
    await search(data.title);
    $('searchMsg').textContent = $('results').childElementCount
      ? `Gevonden op titel "${data.title}". Kijk of de artiest klopt.`
      : `"${data.title}" staat niet in je muziekmap of op Audius.`;
  } catch (err) {
    $('searchMsg').textContent = err.message;
  }
};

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
  swoosh: () => tone(150, 0, 0.8, 'sawtooth', 0.2, 2400),
  applause: () => { for (let i = 0; i < 260; i++) noise(Math.random() * 2.5, 0.03, 0.35 * Math.sin(Math.PI * (i % 100) / 100) + 0.1, 1500 + Math.random() * 1500); },
  drums: () => { for (let i = 0; i < 40; i++) noise(i * 0.045, 0.04, 0.1 + i / 80, 220); noise(1.85, 0.6, 0.9, 5000); },
  clock: () => { [0, 1, 2].forEach(s => tone(660, s, 0.15, 'square', 0.2)); tone(1320, 3, 0.6, 'square', 0.25); }
};
// kort ruisje, de basis voor applaus en trommels
function noise(start, length, volume, freq) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), g = ctx.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  g.gain.value = volume;
  source.connect(filter).connect(g).connect(master);
  source.start(ctx.currentTime + start);
}
document.querySelectorAll('[data-jingle]').forEach(b => b.onclick = () => { setupAudio(); jingles[b.dataset.jingle](); });

// eigen jingles blijven op deze computer bewaard
let ownJingles = [];
const saveJingles = () => store('readwrite', s => s.put(ownJingles.map(({ name, blob }) => ({ name, blob })), 'jingles'))
  .catch(() => { $('jingleMsg').textContent = 'Bewaren lukt niet in deze browser; de jingle verdwijnt als je de pagina sluit.'; });

async function playJingle(jingle) {
  setupAudio();
  try {
    jingle.buffer ||= await ctx.decodeAudioData(await jingle.blob.arrayBuffer());
    const source = ctx.createBufferSource();
    source.buffer = jingle.buffer;
    source.connect(master);
    source.start();
  } catch { $('jingleMsg').textContent = `"${jingle.name}" kan niet worden afgespeeld.`; }
}
function showJingles() {
  $('ownJingles').replaceChildren(...ownJingles.map(j => el('span', { className: 'pad' },
    el('button', { textContent: j.name, onclick: () => playJingle(j) }),
    el('button', { className: 'small', textContent: '✕', title: `Verwijder ${j.name}`, onclick: () => {
      if (!confirm(`Jingle "${j.name}" verwijderen?`)) return;
      ownJingles = ownJingles.filter(o => o !== j);
      showJingles();
      saveJingles();
    } }))));
}
function addJingle(name, blob) {
  ownJingles.push({ name: name.slice(0, 30), blob });
  showJingles();
  saveJingles();
}
store('readonly', s => s.get('jingles')).then(list => { ownJingles = [...(list || []), ...ownJingles]; showJingles(); }).catch(() => {});

$('jingleFile').onchange = e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) addJingle(file.name.replace(/\.[^.]+$/, ''), file);
};

let jingleRecorder = null, jingleStop;
$('jingleRec').onclick = async () => {
  if (jingleRecorder) return jingleRecorder.stop();
  if (!await openMic()) return;
  if (jingleRecorder) return;
  const parts = [];
  jingleRecorder = new MediaRecorder(micStream);
  jingleRecorder.ondataavailable = e => parts.push(e.data);
  jingleRecorder.onstop = () => {
    clearTimeout(jingleStop);
    const name = $('jingleName').value.trim() || `Jingle ${ownJingles.length + 1}`;
    addJingle(name, new Blob(parts, { type: jingleRecorder.mimeType }));
    jingleRecorder = null;
    $('jingleName').value = '';
    $('jingleRec').textContent = '🎙️ Neem op';
    $('jingleRec').classList.remove('on');
    $('jingleMsg').textContent = `"${name}" staat bij je jingles.`;
  };
  jingleRecorder.start();
  jingleStop = setTimeout(() => jingleRecorder?.stop(), 30000);
  $('jingleRec').textContent = '⏹ Stop opname';
  $('jingleRec').classList.add('on');
  $('jingleMsg').textContent = 'Opnemen... (hooguit 30 seconden)';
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

// ---------- top 10 en Kersttop 50 ----------
function showTop(chart, songs) {
  const list = $(chart === 'xmas' ? 'xmas' : 'top');
  if (!songs.length) return list.replaceChildren(el('li', { className: 'muted', textContent: 'Nog geen stemmen' }));
  list.replaceChildren(...songs.map((s, i) => el('li', {},
    el('span', { className: 'grow' }, `${i + 1}. ${s.title} `, el('span', { className: 'muted', textContent: `(${s.votes})` })),
    chart === 'top10' ? el('button', { className: 'small', textContent: '⭐', title: 'Maak nummer van de week', onclick: () => link.send({ type: 'week-set', title: s.title }) }) : '',
    el('button', { className: 'small', textContent: '🔍', title: 'Zoek dit nummer', onclick: () => {
      $('search').value = s.title;
      search(s.title);
      $('search').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } }),
    el('button', { className: 'small', textContent: '🗑️', title: 'Haal uit de lijst', onclick: () => link.send({ type: 'top10-delete', chart, id: s.id }) }))));
}
$('topReset').onclick = () => { if (confirm('Alle stemmen van de top 10 wissen?')) link.send({ type: 'top10-reset', chart: 'top10' }); };
$('xmasReset').onclick = () => { if (confirm('Alle stemmen van de Kersttop 50 wissen?')) link.send({ type: 'top10-reset', chart: 'xmas' }); };

// ---------- verzoekjes en chat ----------
function showRequests(list) {
  if (!list.length) return $('requests').replaceChildren(el('li', { className: 'muted', textContent: 'Nog geen verzoekjes' }));
  $('requests').replaceChildren(...list.map(r => {
    const info = el('span', { className: 'grow' }, el('div', { textContent: r.text }), el('div', { className: 'muted', textContent: `van ${r.name}${r.votes ? ` · ${r.votes} ${r.votes === 1 ? 'stem' : 'stemmen'}` : ''}` }));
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
