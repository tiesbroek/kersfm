const $ = id => document.getElementById(id);

// Maakt elementen met textContent, zodat chatberichten nooit als HTML worden uitgevoerd
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Verbinding met de server die vanzelf opnieuw verbindt
function connect(onMessage, onOpen) {
  const link = { ws: null };
  (function open() {
    link.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    link.ws.onopen = () => onOpen && onOpen();
    link.ws.onmessage = e => onMessage(JSON.parse(e.data));
    link.ws.onclose = () => { onMessage({ type: 'disconnected' }); setTimeout(open, 2000); };
  })();
  link.send = msg => {
    if (link.ws.readyState !== 1) return false;
    link.ws.send(JSON.stringify(msg));
    return true;
  };
  return link;
}

function showBadge(mode) {
  const names = { live: '● LIVE', replay: '↻ Herhaling', auto: '♫ Nonstop', off: 'Offline' };
  $('badge').textContent = names[mode] || 'Offline';
  $('badge').className = 'badge ' + (names[mode] ? mode : '');
}

function chatLine(m, onDelete) {
  const li = el('li', { className: m.dj ? 'isdj' : '' },
    el('span', { className: 'grow' }, el('b', { textContent: m.name + ': ' }), m.text));
  if (onDelete) li.append(el('button', { className: 'small', textContent: '✕', title: 'Verwijder', onclick: () => onDelete(m.id) }));
  return li;
}

function addChat(messages, replace, onDelete) {
  const list = $('chat');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  if (replace) list.replaceChildren();
  list.append(...messages.map(m => chatLine(m, onDelete)));
  if (atBottom || replace) list.scrollTop = list.scrollHeight;
}
