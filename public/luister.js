const audio = $('audio');
let wantPlay = false, live = false, retry;

try { $('name').value = localStorage.getItem('kersfm-naam') || ''; } catch {}
$('name').onchange = () => { try { localStorage.setItem('kersfm-naam', $('name').value); } catch {} };

function setState(text) { $('state').textContent = text; }

function start() {
  clearTimeout(retry);
  if (!wantPlay) return;
  if (!live) return setState('Wachten tot een DJ live gaat...');
  setState('Verbinden...');
  audio.src = '/stream?t=' + Date.now();   // altijd bij het live-moment beginnen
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

audio.onplaying = () => { $('player').classList.add('playing'); setState('Je luistert live'); };
audio.onwaiting = () => setState('Bufferen...');
audio.onpause = audio.onemptied = () => $('player').classList.remove('playing');
audio.onended = audio.onerror = () => {
  $('player').classList.remove('playing');
  if (wantPlay && live) { clearTimeout(retry); retry = setTimeout(start, 2500); }
};

const link = connect(msg => {
  if (msg.type === 'status') {
    const cameOnline = msg.live && !live;
    live = msg.live;
    showBadge(live);
    $('dj').textContent = live ? `DJ ${msg.dj}` : 'Er is nu geen DJ live';
    $('title').textContent = live ? (msg.title || 'Live uitzending') : 'Kom straks terug';
    if (live && msg.link?.startsWith('https://audius.co/')) {
      $('title').append(el('div', {}, el('a', { className: 'muted', href: msg.link, target: '_blank', rel: 'noopener', textContent: 'Luister op Audius' })));
    }
    $('count').textContent = live ? `🎧 ${msg.listeners} ${msg.listeners === 1 ? 'luisteraar' : 'luisteraars'}` : '';
    if (msg.history.length) {
      $('history').replaceChildren(...msg.history.map(h => el('li', {},
        el('span', { className: 'muted', textContent: new Date(h.time).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) }),
        el('span', { className: 'grow', textContent: h.title }))));
    }
    if (cameOnline && wantPlay) start();
    if (!live && wantPlay) {
      audio.removeAttribute('src');
      audio.load();
      setState('Wachten tot een DJ live gaat...');
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: msg.title || 'KersFM', artist: msg.dj ? `DJ ${msg.dj}` : 'KersFM' });
    }
  }
  if (msg.type === 'chat-history') addChat(msg.messages, true);
  if (msg.type === 'chat') addChat([msg.message]);
  if (msg.type === 'request-ok') { $('requestMsg').textContent = 'Verzoekje verstuurd!'; $('request').value = ''; }
  if (msg.type === 'error') $('requestMsg').textContent = msg.text;
  if (msg.type === 'disconnected') showBadge(false), live = false;
});

$('chatForm').onsubmit = e => {
  e.preventDefault();
  if (link.send({ type: 'chat', name: $('name').value, text: $('message').value })) $('message').value = '';
};
$('requestForm').onsubmit = e => {
  e.preventDefault();
  link.send({ type: 'request', name: $('name').value, text: $('request').value });
};
