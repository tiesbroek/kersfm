const audio = $('audio');
let wantPlay = false, status = { mode: 'off', available: false }, retry, sleepTimer;

try { $('name').value = localStorage.getItem('kersfm-naam') || ''; } catch {}
$('name').onchange = () => { try { localStorage.setItem('kersfm-naam', $('name').value); } catch {} };

function setState(text) { $('state').textContent = text; }
const playingText = () => ({ live: 'Je luistert live', replay: 'Je luistert naar een herhaling', auto: 'Nonstop muziek tot de volgende DJ' }[status.mode] || 'Je luistert');

function start() {
  clearTimeout(retry);
  if (!wantPlay) return;
  if (!status.available) return setState('Wachten tot er een DJ is...');
  setState('Verbinden...');
  audio.src = '/stream?t=' + Date.now();   // altijd bij het moment van nu beginnen
  audio.play().catch(err => {
    if (err.name === 'NotAllowedError') { stop(); setState('Druk nog een keer op play'); }
  });
}
function stop() {
  wantPlay = false;
  clearTimeout(retry);
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  button(false);
  setState('Druk op play om te luisteren');
}
function button(playing) {
  $('play').textContent = playing ? '⏸' : '▶';
  $('play').setAttribute('aria-label', playing ? 'Pauzeren' : 'Afspelen');
}

$('play').onclick = () => {
  if (wantPlay) return stop();
  wantPlay = true;
  button(true);
  start();
};
$('volume').oninput = e => { audio.volume = e.target.value; };
audio.volume = 0.8;

audio.onplaying = () => { $('player').classList.add('playing'); setState(playingText()); };
audio.onwaiting = () => setState('Bufferen...');
audio.onpause = audio.onemptied = () => $('player').classList.remove('playing');
audio.onended = audio.onerror = () => {
  $('player').classList.remove('playing');
  if (wantPlay && status.available) { clearTimeout(retry); retry = setTimeout(start, 2500); }
};

$('sleep').onchange = e => {
  clearTimeout(sleepTimer);
  const minutes = Number(e.target.value);
  if (minutes) sleepTimer = setTimeout(() => { stop(); e.target.value = '0'; }, minutes * 60000);
};

$('share').onclick = async () => {
  const data = { title: 'KersFM', text: 'Luister mee met KersFM 🍒', url: location.origin };
  try {
    if (navigator.share) await navigator.share(data);
    else { await navigator.clipboard.writeText(data.url); $('share').textContent = '✓ Link gekopieerd'; }
  } catch {}
};

function float(emoji) {
  if ($('floats').childElementCount > 30) return;
  const node = el('span', { textContent: emoji });
  node.style.left = `${Math.random() * 80 + 5}%`;
  node.onanimationend = () => node.remove();
  $('floats').append(node);
  setTimeout(() => node.remove(), 3000);
}
document.querySelectorAll('[data-react]').forEach(b => b.onclick = () => link.send({ type: 'react', emoji: b.dataset.react }));

function when(ms) {
  return new Date(ms).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
}

// de kers blijft staan tot de hoes echt geladen is
let wanted = null;
function showCover(url) {
  if (url === wanted) return;
  wanted = url;
  $('label').style.backgroundImage = '';
  $('label').textContent = '🍒';
  if (!url) return;
  const img = new Image();
  img.onload = () => {
    if (wanted !== url) return;
    $('label').style.backgroundImage = `url("${img.src}")`;
    $('label').textContent = '';
  };
  img.src = url;
}

function render(msg) {
  const wasAvailable = status.available;
  status = msg;
  showBadge(msg.mode);
  const kicker = {
    live: `DJ ${msg.dj} · nu live`,
    replay: `Herhaling · DJ ${msg.dj}${msg.replayDate ? ' · ' + when(msg.replayDate) : ''}`,
    auto: 'Nonstop muziek'
  }[msg.mode];
  $('dj').textContent = kicker || (msg.replays ? 'Geen DJ live · herhalingen staan klaar' : 'Geen DJ live');
  $('title').textContent = msg.title || (msg.mode === 'live' ? 'Live uitzending' : msg.mode === 'off' ? 'Zet hem aan' : 'KersFM');

  const cover = msg.image?.startsWith('https://') ? msg.image : null;
  showCover(cover);
  $('source').hidden = !msg.link?.startsWith('https://audius.co/');
  if (!$('source').hidden) $('source').href = msg.link;
  $('count').textContent = msg.listeners ? `🎧 ${msg.listeners} ${msg.listeners === 1 ? 'luisteraar' : 'luisteraars'}` : '';

  if (msg.history.length) {
    $('history').replaceChildren(...msg.history.map(h => {
      const li = el('li', {});
      if (h.image?.startsWith('https://')) li.append(el('img', { src: h.image, alt: '', onerror: e => e.target.remove() }));
      li.append(el('span', { className: 'grow', textContent: h.title }),
        el('span', { className: 'muted', textContent: new Date(h.time).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) }));
      return li;
    }));
  }

  document.title = msg.title ? `${msg.title} · KersFM` : 'KersFM – internetradio';
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: msg.title || 'KersFM', artist: kicker || 'KersFM',
      artwork: cover ? [{ src: cover }] : []
    });
  }
  if (wantPlay && msg.available && !wasAvailable) start();
  else if (wantPlay && !audio.paused && audio.readyState > 2) setState(playingText());
}

const link = connect(msg => {
  if (msg.type === 'status') render(msg);
  if (msg.type === 'react') float(msg.emoji);
  if (msg.type === 'chat-history') addChat(msg.messages, true);
  if (msg.type === 'chat') addChat([msg.message]);
  if (msg.type === 'request-ok') { $('requestMsg').textContent = 'Verzoekje verstuurd! 🍒'; $('request').value = ''; }
  if (msg.type === 'error') $('requestMsg').textContent = msg.text;
  if (msg.type === 'disconnected') { showBadge('off'); status = { ...status, available: false }; }
});

// zolang je luistert af en toe een seintje, anders valt een gratis server in slaap
setInterval(() => { if (wantPlay) link.send({ type: 'ping' }); }, 4 * 60 * 1000);

$('chatForm').onsubmit = e => {
  e.preventDefault();
  if (link.send({ type: 'chat', name: $('name').value, text: $('message').value })) $('message').value = '';
};
$('requestForm').onsubmit = e => {
  e.preventDefault();
  link.send({ type: 'request', name: $('name').value, text: $('request').value });
};
