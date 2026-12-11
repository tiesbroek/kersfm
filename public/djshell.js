// Het DJ-menu: pagina's, kolommen met tabbladen, stipjes en de eigen weergave per DJ.
const COLORS = { kers: '#e8355c', blauw: '#3b82f6', groen: '#1f9d63', paars: '#8b5cf6', oranje: '#e8751a' };
const ZONES = { left: 'Links', mid: 'Midden', right: 'Rechts', show: 'Show', manage: 'Instellingen', off: 'Verbergen' };
const PANELS = {};          // naam -> element
const STANDARD = {};        // naam -> plek
const unreadCount = {};
let view = { zones: {}, order: [], active: {}, color: 'kers', compact: false, mirror: false };
let page = 'live', who = '';

document.querySelectorAll('[data-panel]').forEach(p => {
  PANELS[p.dataset.panel] = p;
  STANDARD[p.dataset.panel] = p.dataset.zone;
});
const zoneOf = name => Object.hasOwn(ZONES, view.zones?.[name]) ? view.zones[name] : STANDARD[name];
const ordered = () => {
  const saved = (view.order || []).filter(n => Object.hasOwn(PANELS, n));
  return [...saved, ...Object.keys(PANELS).filter(n => !saved.includes(n))];
};
const available = name => !PANELS[name].hidden;   // DJ-accounts is er alleen voor de beheerder

function render() {
  const names = ordered();
  for (const zone of ['left', 'mid', 'right', 'show', 'manage']) {
    const box = document.querySelector(`[data-zone="${zone}"]:not([data-panel])`);
    const here = names.filter(n => zoneOf(n) === zone);
    for (const name of here) box.append(PANELS[name]);
    const bar = box.querySelector(':scope > .zonetabs');
    if (!bar) { here.forEach(n => PANELS[n].classList.remove('away')); continue; }
    // in de kolommen is steeds een onderdeel open
    const shown = here.filter(available);
    const open = shown.includes(view.active?.[zone]) ? view.active[zone] : shown[0];
    for (const name of here) PANELS[name].classList.toggle('away', name !== open);
    bar.replaceChildren(...shown.map(name => {
      const tab = el('button', { type: 'button', className: name === open ? 'active' : '', textContent: PANELS[name].dataset.title,
        onclick: () => showPanel(name) });
      if (name === open) unreadCount[name] = 0;
      if (unreadCount[name]) tab.append(el('span', { className: 'dot', textContent: unreadCount[name] > 9 ? '9+' : unreadCount[name] }));
      return tab;
    }));
    bar.hidden = !shown.length;
    box.classList.toggle('empty', !shown.length && zone !== 'mid');
  }
  for (const [name, panel] of Object.entries(PANELS)) panel.classList.toggle('off', zoneOf(name) === 'off');
}

function showPage(name) {
  page = name;
  document.querySelectorAll('[data-page]').forEach(b => b.classList.toggle('active', b.dataset.page === name));
  document.querySelectorAll('[data-page-view]').forEach(m => { m.hidden = m.dataset.pageView !== name; });
  render();
}
function showPanel(name) {
  const zone = zoneOf(name);
  if (zone === 'off') return;
  if (zone === 'show' || zone === 'manage') return showPage(zone);
  view.active = { ...view.active, [zone]: name };
  if (page !== 'live') showPage('live'); else render();
  if (name === 'chat') $('chat').scrollTop = $('chat').scrollHeight;
  save();
}
// nieuw verzoekje, groetje of chatbericht: stipje op het tabblad als je het niet ziet
function markUnread(name, n) {
  const panel = PANELS[name];
  const visible = page === 'live' ? !panel.classList.contains('away') && zoneOf(name) !== 'off' : zoneOf(name) === page;
  if (!visible) { unreadCount[name] = (unreadCount[name] || 0) + n; render(); }
}

document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => showPage(b.dataset.page));
// op een vergrootglas klikken brengt je naar de zoekbalk
document.addEventListener('click', e => { if (e.target.closest('[title="Zoek dit nummer"]')) showPanel('zoek'); });

// ---------- eigen weergave ----------
function style() {
  document.documentElement.style.setProperty('--cherry', COLORS[view.color] || COLORS.kers);
  document.documentElement.style.setProperty('--glow', (COLORS[view.color] || COLORS.kers) + '33');
  document.body.classList.toggle('compact', !!view.compact);
  document.body.classList.toggle('mirror', !!view.mirror);
  $('compact').checked = !!view.compact;
  $('mirror').checked = !!view.mirror;
}
function save() {
  if (!who) return;
  try { localStorage.setItem('kersfm-weergave-' + who, JSON.stringify(view)); } catch {}
  link.send({ type: 'layout-save', layout: view });
}
function change(edit) {
  edit();
  style();
  render();
  viewList();
  save();
}
function move(name, step) {
  const order = ordered();
  const same = order.filter(n => zoneOf(n) === zoneOf(name));
  const other = same[same.indexOf(name) + step];
  if (!other) return;
  change(() => {
    const a = order.indexOf(name), b = order.indexOf(other);
    [order[a], order[b]] = [order[b], order[a]];
    view.order = order;
  });
}
function viewList() {
  const names = ordered().filter(available);
  $('viewList').replaceChildren(...Object.keys(ZONES).flatMap(zone => names.filter(n => zoneOf(n) === zone)).map(name => {
    const title = PANELS[name].dataset.title;
    const select = el('select', { ariaLabel: `Plek voor ${title}`, onchange: () => change(() => { view.zones = { ...view.zones, [name]: select.value }; }) },
      ...Object.entries(ZONES).map(([value, text]) => el('option', { value, textContent: text, selected: value === zoneOf(name) })));
    return el('li', {}, el('span', { className: 'grow', textContent: title }), select,
      el('button', { type: 'button', className: 'small', textContent: '↑', ariaLabel: `Omhoog: ${title}`, onclick: () => move(name, -1) }),
      el('button', { type: 'button', className: 'small', textContent: '↓', ariaLabel: `Omlaag: ${title}`, onclick: () => move(name, 1) }));
  }));
}
for (const [name, color] of Object.entries(COLORS)) {
  const swatch = el('button', { type: 'button', className: 'swatch', title: name, ariaLabel: `Kleur ${name}`, onclick: () => change(() => { view.color = name; }) });
  swatch.style.background = color;
  $('swatches').append(swatch);
}
$('compact').onchange = () => change(() => { view.compact = $('compact').checked; });
$('mirror').onchange = () => change(() => { view.mirror = $('mirror').checked; });
$('viewReset').onclick = () => {
  if (confirm('Je weergave terugzetten naar standaard?')) change(() => { view = { zones: {}, order: [], active: {}, color: 'kers', compact: false, mirror: false }; });
};
$('viewButton').onclick = () => { viewList(); $('view').showModal(); };
$('viewDone').onclick = () => $('view').close();

function onLayout(msg) {
  if (msg.type === 'auth-ok') {
    who = msg.name.toLowerCase();
    $('pages').hidden = $('viewButton').hidden = false;
    setTimeout(render);   // na het tonen of verbergen van DJ-accounts
  }
  if (msg.type === 'auth-fail') $('pages').hidden = $('viewButton').hidden = true;
  if (msg.type !== 'layout') return;
  let saved = msg.layout;
  if (!saved) try { saved = JSON.parse(localStorage.getItem('kersfm-weergave-' + who)); } catch {}
  view = { zones: {}, order: [], active: {}, color: 'kers', compact: false, mirror: false, ...saved };
  style();
  render();
}
render();
