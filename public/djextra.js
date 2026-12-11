// DJ-paneel: poll, quiz, shoutouts, schema, profiel en statistieken.
const when = ms => new Date(ms).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const empty = text => el('li', { className: 'muted', textContent: text });
const small = (textContent, title, onclick) => el('button', { className: 'small', type: 'button', textContent, title, onclick });

$('pollForm').onsubmit = e => {
  e.preventDefault();
  link.send({ type: 'poll-start', question: $('pollQ').value, options: [...document.querySelectorAll('.pollOpt')].map(i => i.value) });
};
$('pollClose').onclick = () => link.send({ type: 'poll-close' });
$('pollRemove').onclick = () => link.send({ type: 'poll-remove' });
$('quizStart').onclick = () => link.send({ type: 'quiz-start', answer: $('quizAnswer').value });
$('quizStop').onclick = () => link.send({ type: 'quiz-stop' });
$('scoresReset').onclick = () => { if (confirm('Alle quizpunten wissen?')) link.send({ type: 'scores-reset' }); };

$('scheduleForm').onsubmit = e => {
  e.preventDefault();
  link.send({ type: 'schedule-add', title: $('showTitle').value, start: new Date($('showStart').value).getTime() });
};

// foto verkleinen tot een klein vierkantje voordat hij verstuurd wordt
async function smallPhoto(file) {
  const image = await createImageBitmap(file);
  const canvas = el('canvas', { width: 160, height: 160 });
  const side = Math.min(image.width, image.height);
  canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 160, 160);
  return canvas.toDataURL('image/jpeg', 0.8);
}
$('profileForm').onsubmit = async e => {
  e.preventDefault();
  let photo = '';
  try { if ($('photo').files[0]) photo = await smallPhoto($('photo').files[0]); }
  catch { return void ($('djMsg').textContent = 'Die foto kan niet gelezen worden.'); }
  link.send({ type: 'profile-save', about: $('about').value, music: $('music').value, photo });
};

let youtubeOn = false;
$('youtube').onclick = () => {
  if (youtubeOn) return link.send({ type: 'youtube-stop' });
  if (confirm('Alles wat nu op de radio is gaat live op YouTube. YouTube kan de stream stoppen bij beschermde muziek. Doorgaan?')) link.send({ type: 'youtube-start' });
};

function onDjExtra(msg) {
  if (msg.type === 'auth-ok') $('accountsCard').hidden = !msg.head;
  if (msg.type === 'accounts') {
    $('accountList').replaceChildren(...msg.djs.map(d => el('li', {},
      el('span', { className: 'grow', textContent: d.name }),
      el('button', { className: 'small', textContent: 'Verwijder', onclick: () => {
        if (confirm(`DJ ${d.name} verwijderen?`)) link.send({ type: 'account-remove', id: d.id });
      } }))));
  }
  if (msg.type === 'account-msg') {
    $('accountMsg').textContent = msg.text;
    if (msg.ok) $('accountForm').reset();
  }
  if (msg.type === 'moderation') {
    if (document.activeElement !== $('filterWords')) $('filterWords').value = msg.words.join(', ');
    $('blockList').replaceChildren(...msg.blocked.map(b => el('li', {},
      el('span', { className: 'grow', textContent: `${b.name} · tot ${new Date(b.until).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}` }),
      el('button', { className: 'small', textContent: 'Deblokkeer', onclick: () => link.send({ type: 'chat-unblock', id: b.id }) }))));
  }
  if (msg.type === 'dj-ok' && msg.action === 'filter-save') $('filterMsg').textContent = 'Bewaard.';
  if (msg.type === 'youtube') {
    youtubeOn = msg.on;
    $('youtube').disabled = !msg.ready;
    $('youtube').classList.toggle('on', msg.on);
    $('youtube').textContent = msg.on ? '⏹ Stop YouTube' : '▶ Start op YouTube';
    $('youtubeMsg').textContent = msg.error || (!msg.ready ? 'Nog niet ingesteld: zet YT_STREAM_KEY op de server.'
      : msg.on ? 'De server stuurt nu naar YouTube. Je pc mag uit.' : 'De server doet het zelf, zonder pc.');
  }
  if (msg.type === 'dj-error') $('djMsg').textContent = '⚠️ ' + msg.text;
  if (msg.type === 'dj-ok') {
    $('djMsg').textContent = '✓ Gelukt';
    if (msg.action === 'schedule-add') $('showTitle').value = '';
    if (msg.action === 'quiz-start') $('quizAnswer').value = '';
    setTimeout(() => { $('djMsg').textContent = ''; }, 3000);
  }
  if (msg.type === 'quiz') $('quizState').textContent = msg.active ? '🤫 Quiz loopt: de titel is verborgen.' : 'Geen quiz bezig.';
  if (msg.type === 'poll') $('pollState').textContent = msg.poll
    ? `${msg.poll.open ? 'Loopt' : 'Gesloten'}: ${msg.poll.options.map(o => `${o.text} ${o.votes}`).join(' · ')}` : 'Geen poll.';
  if (msg.type === 'shouts') $('shouts').replaceChildren(...(msg.shouts.length ? msg.shouts.map(s => el('li', {},
    el('span', { className: 'grow' }, el('div', { textContent: s.text }), el('div', { className: 'muted', textContent: `van ${s.name}` })),
    small('✓', 'Voorgelezen', () => link.send({ type: 'shout-done', id: s.id })))) : [empty('Nog geen shoutouts')]));
  if (msg.type === 'show') {
    $('weekNow').replaceChildren(...(msg.weekSong ? [`⭐ Nummer van de week: ${msg.weekSong} `, small('✕', 'Weghalen', () => link.send({ type: 'week-set', title: '' }))] : ['Klik op ⭐ voor het nummer van de week.']));
    $('schedule').replaceChildren(...(msg.schedule.length ? msg.schedule.map(s => el('li', {},
      el('span', { className: 'grow' }, el('div', { textContent: s.title }), el('div', { className: 'muted', textContent: `${when(s.start)} · DJ ${s.dj}` })),
      small('🗑️', 'Verwijder', () => link.send({ type: 'schedule-delete', id: s.id })))) : [empty('Nog niks gepland')]));
    $('profiles').replaceChildren(...msg.profiles.map(p => el('li', {},
      el('span', { className: 'grow', textContent: `DJ ${p.name}` }),
      small('🗑️', 'Verwijder profiel', () => { if (confirm(`Profiel van ${p.name} verwijderen?`)) link.send({ type: 'profile-delete', name: p.name }); }))));
  }
  if (msg.type === 'stats') $('stats').replaceChildren(...(msg.stats.length ? msg.stats.map(s => el('li', {},
    el('span', { className: 'grow' },
      el('div', { textContent: `DJ ${s.dj} · ${when(s.start)}` }),
      el('div', { className: 'muted', textContent: `${s.minutes} min · max. ${s.peak} luisteraars · ${s.songs} nummers · ${s.reactions} reacties` }),
      el('div', { className: 'muted', textContent: s.top.filter(t => t.count).map(t => `${t.title} (${t.count})`).join(', ') }))))
    : [empty('Na je eerste uitzending zie je hier cijfers')]));
}

$('accountForm').onsubmit = e => {
  e.preventDefault();
  link.send({ type: 'account-save', name: $('accountName').value, password: $('accountPass').value });
};
$('filterSave').onclick = () => link.send({ type: 'filter-save', words: $('filterWords').value });
