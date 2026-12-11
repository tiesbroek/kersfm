// Favorieten, stemmen op verzoekjes, nummer delen en een melding als een DJ live gaat.

// ---------- favorieten (alleen op dit apparaat) ----------
let favorites = [];
try { favorites = JSON.parse(localStorage.getItem('kersfm-favorieten')) || []; } catch {}
let song = null, lastMode = null;

function heartButton(title) {
  const on = favorites.includes(title);
  return el('button', {
    className: 'small heart' + (on ? ' on' : ''), textContent: '🤍',
    title: on ? 'Uit favorieten' : 'Bewaar bij favorieten', onclick: () => toggleFavorite(title)
  });
}
function toggleFavorite(title) {
  favorites = favorites.includes(title) ? favorites.filter(t => t !== title) : [title, ...favorites].slice(0, 100);
  try { localStorage.setItem('kersfm-favorieten', JSON.stringify(favorites)); } catch {}
  showFavorites();
}
function showFavorites() {
  $('favorites').replaceChildren(...(favorites.length ? favorites.map(title => el('li', {},
    el('span', { className: 'grow', textContent: title }), spotifyButton(title), heartButton(title)))
    : [el('li', { className: 'muted', textContent: 'Klik op 🤍 om een nummer te bewaren' })]));
  const on = favorites.includes(song);
  $('heartNow').textContent = '🤍';
  $('heartNow').classList.toggle('liked', on);
  // de hartjes bij "Net gedraaid" meteen bijwerken
  for (const row of $('history').children) {
    const old = row.querySelector('.heart');
    if (old) old.replaceWith(heartButton(row.querySelector('.grow').textContent));
  }
}
function onSong(msg) {
  song = msg.title && msg.mode !== 'off' && !msg.secret ? msg.title : null;
  $('heartNow').hidden = $('shareSong').hidden = !song;
  const on = favorites.includes(song);
  $('heartNow').textContent = '🤍';
  $('heartNow').classList.toggle('liked', on);
  if (lastMode && lastMode !== 'live' && msg.mode === 'live') notifyLive(msg.dj);
  lastMode = msg.mode;
}
$('heartNow').onclick = () => song && toggleFavorite(song);
showFavorites();

// ---------- nummer delen ----------
$('shareSong').onclick = async () => {
  if (!song) return;
  const text = `Ik luister nu naar "${song}" op KersFM 🍒`;
  if (navigator.share) {
    try { await navigator.share({ title: 'KersFM', text, url: location.origin }); } catch {}
  } else {
    window.open('https://wa.me/?text=' + encodeURIComponent(`${text} ${location.origin}`), '_blank', 'noopener');
  }
};

// ---------- stemmen op verzoekjes ----------
function showWishes(items) {
  $('wishes').replaceChildren(...items.map(w => el('li', {},
    el('span', { className: 'grow', textContent: w.text }),
    el('button', { className: 'small' + (w.mine ? ' on' : ''), textContent: `👍 ${w.votes}`, title: w.mine ? 'Haal je stem weg' : 'Stem op dit verzoekje',
      onclick: () => link.send({ type: 'wish-vote', id: w.id }) }))));
}
function onFans(msg) {
  if (msg.type === 'wishes') showWishes(msg.items);
  if (msg.type === 'blocked') $('requestMsg').textContent = $('shoutMsg').textContent = $('state').textContent = msg.text;
}

// ---------- melding (werkt zolang deze pagina ergens open staat) ----------
let wantNotify = false;
try { wantNotify = localStorage.getItem('kersfm-melding') === 'aan'; } catch {}
const canNotify = 'Notification' in window && 'serviceWorker' in navigator;
function showNotifyButton() {
  const on = wantNotify && Notification.permission === 'granted';
  $('notify').textContent = on ? '🔔 Melding staat aan' : '🔔 Meld als een DJ live gaat';
  $('notify').classList.toggle('on', on);
}
if (canNotify) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  $('notify').hidden = false;
  showNotifyButton();
  $('notify').onclick = async () => {
    wantNotify = !(wantNotify && Notification.permission === 'granted');
    if (wantNotify && await Notification.requestPermission() !== 'granted') {
      wantNotify = false;
      $('state').textContent = 'Meldingen zijn geblokkeerd in je browser.';
    }
    try { localStorage.setItem('kersfm-melding', wantNotify ? 'aan' : 'uit'); } catch {}
    showNotifyButton();
  };
}
async function notifyLive(dj) {
  if (!canNotify || !wantNotify || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker.ready;
  registration.showNotification('KersFM is live 🍒', { body: `DJ ${dj} draait nu.`, tag: 'kersfm-live' });
}
