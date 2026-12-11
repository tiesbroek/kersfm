// Muzieknieuws: haalt automatisch de openbare RSS-feeds van Festivalinfo en Podiuminfo op.
// Hun voorwaarde: berichten alleen in hun geheel overnemen (opmaak aanpassen mag).
const FEEDS = (process.env.NEWS_FEEDS ? process.env.NEWS_FEEDS.split(',') : [
  'https://www.festivalinfo.nl/rss/FestivalinfoNewsRSS.xml',
  'https://www.festivalinfo.nl/rss/PodiuminfoNewsRSS.xml'
]);
const EVERY = 30 * 60 * 1000;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : all;
  })
  .trim();
const tag = (xml, name) => decode(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] || '');
const safeLink = url => /^https?:\/\/(www\.)?(festivalinfo|podiuminfo)\.nl\//.test(url) ? url.replace(/^http:/, 'https:') : null;

function parse(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const link = safeLink(tag(item, 'link'));
    const image = decode(item.match(/<enclosure[^>]*url="([^"]+)"/)?.[1] || '');
    return {
      title: tag(item, 'title'),
      text: tag(item, 'description'),
      link,
      image: safeLink(image),
      date: Date.parse(tag(item, 'pubDate')) || 0,
      source: link?.includes('podiuminfo') ? 'Podiuminfo' : 'Festivalinfo'
    };
  }).filter(n => n.title && n.link);
}

module.exports = function createNews(onChange) {
  const perFeed = new Map();
  let items = [];

  async function refresh() {
    await Promise.all(FEEDS.map(async url => {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'KersFM/1.0 (internetradio)' } });
        if (!r.ok) throw new Error(r.status);
        const found = parse(await r.text());
        if (found.length) perFeed.set(url, found);   // bij een storing blijft het oude nieuws staan
      } catch (err) { console.error('Nieuws ophalen mislukt:', url, err.message); }
    }));
    const seen = new Set();
    const next = [...perFeed.values()].flat()
      .sort((a, b) => b.date - a.date)
      .filter(n => !seen.has(n.title) && seen.add(n.title))
      .slice(0, 30);
    if (JSON.stringify(next) !== JSON.stringify(items)) { items = next; onChange(items); }
  }

  refresh();
  setInterval(refresh, EVERY).unref();
  return { items: () => items };
};
module.exports.parse = parse;
