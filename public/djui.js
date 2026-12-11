// DJ-menu: stipjes, niveaumeters, tijd live, controle vóór live en bewaarde playlists.
let liveSince = 0;

// ---------- stipjes bij nieuwe berichten ----------
const seen = { requests: 0, shouts: 0, chat: 0 };
// telt nieuwe verzoekjes, shoutouts en chatberichten van luisteraars
function count(kind, items) {
  const fresh = items.filter(i => i.id > seen[kind] && !i.dj);
  seen[kind] = Math.max(seen[kind], ...items.map(i => i.id));
  if (fresh.length) markUnread(kind, fresh.length);
}
function onUi(msg) {
  if (msg.type === 'requests') count('requests', msg.requests);
  if (msg.type === 'shouts') count('shouts', msg.shouts);
  if (msg.type === 'chat') count('chat', [msg.message]);
  if (msg.type === 'chat-history') seen.chat = Math.max(seen.chat, ...msg.messages.map(m => m.id));
}

// ---------- niveaumeters ----------
const samples = new Float32Array(2048);
function meter(analyser, bar, text) {
  let level = 0;
  if (analyser) {
    analyser.getFloatTimeDomainData(samples);
    const rms = Math.sqrt(samples.reduce((n, v) => n + v * v, 0) / samples.length);
    level = Math.max(0, Math.min(1, (20 * Math.log10(rms || 1e-6) + 48) / 48));   // -48 dB tot 0 dB
  }
  $(bar).style.width = `${level * 100}%`;
  const word = level < 0.05 ? 'stil' : level < 0.45 ? 'zacht' : level < 0.88 ? 'goed' : 'te hard';
  $(text).textContent = word;
  $(bar).className = word === 'te hard' ? 'hard' : word === 'zacht' ? 'soft' : '';
}
setInterval(() => {
  meter(ctx && outMeter, 'meterOut', 'meterOutText');
  meter(ctx && micStream && micMeter, 'meterMic', 'meterMicText');
}, 100);
setInterval(() => {
  const s = liveSince ? Math.floor((Date.now() - liveSince) / 1000) : 0;
  $('liveTime').textContent = liveSince
    ? `· live ${s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
}, 500);

// ---------- controle vóór live ----------
function checkItems() {
  const loaded = decks.A || decks.B;
  const items = [
    [link.ws.readyState === 1, 'Verbinding met de server', 'Geen verbinding, even wachten.'],
    [!!(loaded || queue.length || pcStream), 'Muziek staat klaar', 'Nog niks klaar: luisteraars horen dan stilte.'],
    [!!micStream, 'Microfoon werkt', 'Microfoon nog niet getest (mag ook zonder).']
  ];
  $('checkList').replaceChildren(...items.map(([ok, good, bad]) =>
    el('li', { textContent: `${ok ? '✅' : '⚠️'} ${ok ? good : bad}` })),
    el('li', { textContent: '🎧 Koptelefoon op als je de microfoon gebruikt.' }));
  $('checkGo').disabled = link.ws.readyState !== 1;
}
function showCheck() { checkItems(); $('check').showModal(); }
$('checkMic').onclick = async () => { await openMic(); checkItems(); };
$('checkCancel').onclick = () => $('check').close();
$('checkGo').onclick = () => { $('check').close(); link.send({ type: 'live-start' }); };

// ---------- bewaarde playlists (in deze browser) ----------
let lists = {};
async function loadLists() {
  try { lists = await store('readonly', s => s.get('playlists')) || {}; } catch {}
  showLists();
}
async function saveLists() {
  try { await store('readwrite', s => s.put(lists, 'playlists')); }
  catch { $('listMsg').textContent = 'Bewaren lukt niet in deze browser.'; }
  showLists();
}
function showLists() {
  $('lists').replaceChildren(...Object.entries(lists).map(([name, tracks]) => el('li', {},
    el('span', { className: 'grow', textContent: `${name} (${tracks.length})` }),
    el('button', { className: 'small', textContent: '➕ Laad', onclick: () => { queue.push(...tracks.map(t => ({ ...t }))); showQueue(); } }),
    el('button', { className: 'small', textContent: '🗑️', title: 'Verwijder playlist',
      onclick: () => { if (confirm(`Playlist "${name}" verwijderen?`)) { delete lists[name]; saveLists(); } } }))));
}
$('listSave').onclick = async () => {
  const name = $('listName').value.trim();
  // losse bestanden (zonder map) kan de browser niet onthouden
  const keep = queue.filter(t => t.id || t.handle);
  if (!name || !keep.length) { $('listMsg').textContent = 'Geef een naam en zet nummers van Audius of uit je muziekmap in de playlist.'; return; }
  lists[name] = keep.map(t => ({ ...t }));
  $('listName').value = '';
  $('listMsg').textContent = keep.length < queue.length ? 'Bewaard, behalve de losse bestanden.' : 'Bewaard.';
  await saveLists();
};
window.addEventListener('DOMContentLoaded', loadLists);
