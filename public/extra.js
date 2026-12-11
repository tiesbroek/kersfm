// Extra's op de luisterpagina: poll, quiz, shoutouts, schema, DJ's, punten, thema's en feestdagen.

// ---------- kleurthema ----------
try { $('theme').value = localStorage.getItem('kersfm-thema') || 'kers'; } catch {}
function applyTheme() { document.documentElement.dataset.theme = $('theme').value; }
$('theme').onchange = () => { applyTheme(); try { localStorage.setItem('kersfm-thema', $('theme').value); } catch {} };
applyTheme();

// ---------- kersenregen ----------
function party(emoji = ['🍒', '🍒', '🍒', '🎉']) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 70; i++) {
    const drop = el('span', { textContent: emoji[i % emoji.length] });
    drop.style.left = Math.random() * 98 + '%';
    drop.style.animationDelay = Math.random() * 2 + 's';
    drop.style.fontSize = 1.2 + Math.random() * 2 + 'rem';
    drop.onanimationend = () => drop.remove();
    $('rain').append(drop);
  }
}

// ---------- luisterpunten (alleen op dit apparaat) ----------
const RANKS = [[0, 'Pitje'], [30, 'Kersenbloesem'], [120, 'Kers'], [600, 'Dubbele kers'], [1500, 'Gouden Kers']];
let minutes = 0;
try { minutes = Number(localStorage.getItem('kersfm-minuten')) || 0; } catch {}
function showRank() {
  const i = RANKS.findLastIndex(r => minutes >= r[0]);
  const next = RANKS[i + 1];
  $('rank').textContent = `${RANKS[i][1]} · ${minutes} ${minutes === 1 ? 'punt' : 'punten'}` + (next ? ` (nog ${next[0] - minutes} tot ${next[1]})` : '');
}
showRank();
setInterval(() => {   // 1 punt per minuut luisteren
  if (audio.paused || audio.readyState < 3) return;
  const before = RANKS.findLastIndex(r => minutes >= r[0]);
  minutes++;
  try { localStorage.setItem('kersfm-minuten', minutes); } catch {}
  showRank();
  if (RANKS.findLastIndex(r => minutes >= r[0]) > before) party();
}, 60000);

// ---------- Kersttop 50 en aftellen naar het nieuwe jaar ----------
const today = new Date();
$('xmasTab').hidden = !(today.getMonth() >= 10);
const newYear = today.getMonth() === 11 ? new Date(today.getFullYear() + 1, 0, 1)
  : today.getMonth() === 0 && today.getDate() === 1 ? new Date(today.getFullYear(), 0, 1) : null;
let celebrated = false;
function countdown() {
  if (!newYear) return;
  const left = Math.floor((newYear - Date.now()) / 1000);
  $('countdown').hidden = false;
  if (left <= 0) {
    $('countdown').textContent = `🎆 Gelukkig ${newYear.getFullYear()}! 🎆`;
    if (!celebrated) { celebrated = true; party(['🎆', '🍒', '🥂', '🎉']); }
    return;
  }
  const d = Math.floor(left / 86400), h = Math.floor(left / 3600) % 24, m = Math.floor(left / 60) % 60, s = left % 60;
  $('countdown').textContent = `🎆 Nog ${d ? d + (d === 1 ? ' dag ' : ' dagen ') : ''}${h} u ${m} m ${s} s tot ${newYear.getFullYear()}`;
}
countdown();
setInterval(countdown, 1000);

// ---------- schema ----------
let schedule = [];
const dayTime = ms => new Date(ms).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
function nextShow() {
  const next = schedule.find(s => s.start > Date.now());
  $('nextShow').hidden = !next;
  if (!next) return;
  const min = Math.ceil((next.start - Date.now()) / 60000);
  const d = Math.floor(min / 1440), h = Math.floor(min / 60) % 24;
  $('nextShow').textContent = `📅 ${next.title} met DJ ${next.dj} over ${d ? d + ' d ' : ''}${d || h ? h + ' u ' : ''}${min % 60} min`;
}
$('nextShow').onclick = () => document.querySelector('[data-tab~=schedule]').click();
setInterval(nextShow, 30000);

function showData(data) {
  schedule = data.schedule;
  nextShow();
  $('schedule').replaceChildren(...(schedule.length ? schedule.map(s => el('li', {},
    el('span', { className: 'grow' }, el('div', { textContent: s.title }), el('div', { className: 'muted', textContent: `DJ ${s.dj}` })),
    el('span', { className: 'muted', textContent: dayTime(s.start) })))
    : [el('li', { className: 'muted', textContent: 'Nog niks gepland' })]));
  $('djs').replaceChildren(...(data.profiles.length ? data.profiles.map(p => el('article', {},
    p.photo ? el('img', { src: p.photo, alt: '' }) : el('div', { className: 'avatar', textContent: '🎧' }),
    el('b', { textContent: `DJ ${p.name}` }),
    el('p', { textContent: p.about }),
    el('div', { className: 'muted', textContent: p.music ? `Draait: ${p.music}` : '' })))
    : [el('p', { className: 'muted', textContent: 'Nog geen profielen' })]));
  $('weekSong').hidden = !data.weekSong;
  $('weekSong').replaceChildren(...(data.weekSong ? [`⭐ Nummer van de week: ${data.weekSong} `, spotifyButton(data.weekSong)] : []));
  $('scores').replaceChildren(...(data.scores.length ? data.scores.map((s, i) => el('li', {},
    el('span', { className: 'rank', textContent: i + 1 }),
    el('span', { className: 'grow', textContent: s.name }),
    el('span', { className: 'muted', textContent: `${s.points} ${s.points === 1 ? 'punt' : 'punten'}` })))
    : [el('li', { className: 'muted', textContent: 'Nog geen punten' })]));
}

// ---------- poll ----------
function showPoll(poll) {
  $('poll').hidden = !poll;
  if (!poll) return;
  const total = poll.options.reduce((n, o) => n + o.votes, 0);
  $('pollQuestion').textContent = `📊 ${poll.question}`;
  $('pollOptions').replaceChildren(...poll.options.map((o, i) => {
    const percent = total ? Math.round(o.votes / total * 100) : 0;
    const button = el('button', { className: poll.mine === i ? 'mine' : '', disabled: !poll.open,
      textContent: `${o.text} · ${percent}%`, onclick: () => link.send({ type: 'poll-vote', id: poll.id, choice: i }) });
    button.style.setProperty('--fill', percent + '%');
    return button;
  }));
  $('pollNote').textContent = `${total} ${total === 1 ? 'stem' : 'stemmen'}${poll.open ? '' : ' · gesloten'}`;
}

// ---------- shoutouts ----------
$('shoutForm').onsubmit = e => {
  e.preventDefault();
  if ($('shout').value.trim()) link.send({ type: 'shout', name: $('name').value, text: $('shout').value });
};

function onExtra(msg) {
  if (msg.type === 'show') showData(msg);
  if (msg.type === 'poll') showPoll(msg.poll);
  if (msg.type === 'quiz') $('quizBanner').hidden = !msg.active;
  if (msg.type === 'party') party();
  if (msg.type === 'shout-ok') { $('shoutMsg').textContent = 'Verstuurd! Wie weet leest de DJ hem voor.'; $('shout').value = ''; }
  if (msg.type === 'shout-error') $('shoutMsg').textContent = msg.text;
}

// donatieknop
fetch('/api/config').then(r => r.json()).then(({ donate }) => {
  if (!donate) return;
  const box = document.getElementById('donate');
  box.querySelector('a').href = donate;
  box.hidden = false;
}).catch(() => {});
