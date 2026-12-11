// Vervangt de emoji vooraan knoppen en kopjes door nette lijnicoontjes.
(() => {
  const P = d => `<path d="${d}"/>`;
  const C = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const play = P('M7 4l13 8-13 8z'), pause = P('M6 4h4v16H6zM14 4h4v16h-4z'), stop = P('M6 6h12v12H6z');
  const heart = P('M12 20s-7.5-4.6-9.2-9.1C1.6 7.6 3.7 4.5 7 4.5c2.100 0 3.8 1.2 5 3 1.2-1.8 2.900-3 5-3 3.300 0 5.400 3.100 4.200 6.400C19.500 15.400 12 20 12 20z');
  const volume = P('M4 9h4l5-4v14l-5-4H4z');
  const mic = P('M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3');
  const trophy = P('M8 4h8v5a4 4 0 0 1-8 0zM8 6H4c0 3 1.500 4 4 4M16 6h4c0 3-1.500 4-4 4M12 13v4M8 20h8');
  const bell = P('M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4');
  const plus = P('M12 5v14M5 12h14'), check = P('M5 12.500l4.500 4.500L19 7.500'), close = P('M6 6l12 12M18 6L6 18');
  const music = P('M9 18V5l11-2v13') + C(6, 18, 3) + C(17, 16, 3);
  const folder = P('M3 6h6l2 2.500h10V19H3z'), trash = P('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13');
  const search = C(11, 11, 6.5) + P('M16 16l4.500 4.500');
  const sliders = P('M5 4v16M12 4v16M19 4v16M3 9h4M10 15h4M17 8h4');
  const chat = P('M4 5h16v11H10l-5 4v-4H4z'), calendar = P('M4 6h16v14H4zM4 10h16M8 3v5M16 3v5');
  const news = P('M4 5h13v14H5a1 1 0 0 1-1-1zM17 9h3v9a1.500 1.500 0 0 1-3 0M7 9h7M7 12.500h7M7 16h4');
  const radio = P('M4 9h16v11H4zM6 9l11-5M14 14h3') + C(9, 14.500, 2.500);
  const gear = C(12, 12, 3) + P('M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100');
  const monitor = P('M3 5h18v11H3zM9 20h6M12 16v4'), headphones = P('M4 16v-4a8 8 0 0 1 16 0v4M4 14h3v6H4zM17 14h3v6h-3z');
  const ICONS = {
    '▶': [play, true], '⏸': [pause, true], '⏹': [stop, true], '■': [stop, true], '●': [C(12, 12, 5), true], '🔴': [C(12, 12, 6), true],
    '⏭': [P('M5 5l9 7-9 7zM17 5h2v14h-2z'), true], '⏏': [P('M12 5l7 9H5zM5 18h14')], '⇄': [P('M4 8h15l-3-3M20 16H5l3 3')],
    '🎙': [mic], '🗣': [P('M4 9v6M8 6v12M12 3v18M16 7v10M20 10v4')], '🎚': [sliders], '💬': [chat], '🎤': [mic], '⚙': [gear],
    '🎨': [P('M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2-.600-1.300.200-2.500 1.700-2.500H18a3 3 0 0 0 3-3C21 7.500 17 3 12 3z') + C(8, 10, 1) + C(12, 7.500, 1) + C(16, 10, 1)],
    '📁': [folder], '💾': [P('M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6')], '➕': [plus], '🍒': [P('M7 15c1-6 5-10 11-11M16 16c-1-5 0-9 2-12') + C(7, 18, 3) + C(16, 19, 3)],
    '📣': [P('M4 10v4h3l9 5V5l-9 5zM19 9v6')], '💨': [P('M3 8h11a2.500 2.500 0 1 0-2.500-2.500M3 12h15a3 3 0 1 1-3 3M3 16h7')],
    '👏': [music], '🥁': [music], '⏱': [C(12, 13, 8) + P('M12 9v4l3 2M9 2h6')], '🖥': [monitor], '👂': [headphones], '🎧': [headphones],
    '🔍': [search], '🚫': [C(12, 12, 8.500) + P('M6 6l12 12')], '✓': [check], '✅': [check], '✕': [close], '🗑': [trash],
    '⭐': [P('M12 3l2.700 5.800 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3.100 1.200-6.200L3 9.600l6.300-.800z')],
    '⚠': [P('M12 4l9 16H3zM12 10v4M12 17v.500')], '🔔': [bell], '🔗': [P('M10 14l4-4M9 8l3-3a4 4 0 0 1 6 6l-3 3M15 16l-3 3a4 4 0 0 1-6-6l3-3')],
    '📤': [P('M12 15V4M8 8l4-4 4 4M5 12v8h14v-8')], '🏆': [trophy], '🤍': [heart], '❤': [heart], '📻': [radio], '📅': [calendar], '📰': [news],
    '🔈': [volume], '🔊': [volume + P('M16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11')], '👍': [P('M7 11v9H4v-9zM7 11l4-7c2 0 2.500 1.500 2 4l-.500 2H19a1.500 1.500 0 0 1 1.500 2l-2 7a1.500 1.500 0 0 1-1.500 1H7')],
    '↻': [P('M20 12a8 8 0 1 1-2.500-5.800M18 3v4h-4')], '♫': [music], '⬇': [P('M12 4v11M8 11l4 4 4-4M5 20h14')], '⤵': [P('M5 5h8a4 4 0 0 1 4 4v10M13 15l4 4 4-4')],
    '🎄': [P('M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5')], '🎆': [P('M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.500 2.500M15.500 15.500L18 18M18 6l-2.500 2.500M8.500 15.500L6 18')],
    '🤫': [C(12, 12, 8.500) + P('M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.800.400-1 .900-1 1.700M12 16.500v.500')], '💿': [C(12, 12, 8.500) + C(12, 12, 2)]
  };
  const TARGETS = 'button,summary,h2,a.donate,a.pill,label.drop,label.volume,.badge,.banner,.muted,.quiz,#count,#checkList li';
  const SKIP = '#chat,.reactions,#floats,.rain,#swatches';
  const lead = /^\s*(\p{Extended_Pictographic}|[■●▶⇄✓✕➕⬇⤵↻♫⏸⏹⏭⏏])️?[ \t]*/u;

  function decorate(element) {
    if (element.closest(SKIP)) return;
    for (const node of [...element.childNodes]) {
      if (node.nodeType !== 3) continue;
      const match = node.nodeValue.match(lead);
      if (!match || !ICONS[match[1]]) continue;
      const [shape, solid] = ICONS[match[1]];
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('class', solid ? 'ic solid' : 'ic');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = shape;
      // een knop met alleen een icoon houdt een naam voor schermlezers
      if (element.tagName === 'BUTTON' && !element.textContent.replace(lead, '').trim() && !element.ariaLabel) {
        element.ariaLabel = element.title || { '▶': 'Afspelen', '⏸': 'Pauzeren', '✓': 'Klaar', '✕': 'Verwijder' }[match[1]] || 'Knop';
      }
      node.nodeValue = node.nodeValue.slice(match[0].length);
      node.before(icon);
      if (!element.textContent.trim()) icon.classList.add('alone');
    }
  }
  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches(TARGETS)) decorate(root);
    root.querySelectorAll(TARGETS).forEach(decorate);
  }
  scan(document.body);
  new MutationObserver(changes => {
    for (const change of changes) {
      const element = change.target.nodeType === 1 ? change.target : change.target.parentElement;
      if (element?.matches(TARGETS)) decorate(element);
      change.addedNodes.forEach(scan);
    }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
})();
