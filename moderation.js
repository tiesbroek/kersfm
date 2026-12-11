// Chatbeheer: scheldwoordenfilter en tijdelijk blokkeren.
const fs = require('fs');
const os = require('os');
const path = require('path');

const WORDS = ['kanker', 'tering', 'tyfus', 'kut', 'klootzak', 'lul', 'hoer', 'slet', 'mongool', 'flikker', 'mietje',
  'eikel', 'kutwijf', 'godverdomme', 'fuck', 'fucking', 'bitch', 'cunt'];
// deze tellen ook als het begin van een langer woord
const STEMS = ['kanker', 'tering', 'tyfus', 'klootzak', 'godver', 'fuck'];
const plain = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[0134@$]/g, c => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', '@': 'a', $: 's' }[c]));
const BLOCK_MS = 15 * 60000;

module.exports = function createModeration({ dir = process.env.DATA_DIR || path.join(os.tmpdir(), 'kersfm-data') } = {}) {
  const file = path.join(dir, 'filter.json');
  let extra = [];
  try { extra = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  let blocks = [];            // { id, name, voter, ip, until }
  let nextId = 1;
  const active = () => (blocks = blocks.filter(b => b.until > Date.now()));

  return {
    mask(text) {
      return String(text).replace(/[\p{L}\p{N}@$]+/gu, word => {
        const w = plain(word);
        return WORDS.includes(w) || extra.includes(w) || STEMS.some(s => w.startsWith(s)) ? '*'.repeat(word.length) : word;
      });
    },
    words: () => extra,
    setWords(value) {
      extra = [...new Set(String(value).split(/[,\n]/).map(w => plain(w.trim())).filter(w => w.length >= 2 && w.length <= 30))].slice(0, 200);
      try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(extra)); }
      catch (err) { console.error('Bewaren mislukt:', err.message); }
    },
    block(name, voter, ip) { active(); blocks.push({ id: nextId++, name, voter, ip, until: Date.now() + BLOCK_MS }); },
    unblock(id) { blocks = blocks.filter(b => b.id !== id); },
    blocked: (voter, ip) => active().some(b => b.voter === voter || b.ip === ip),
    list: () => active().map(({ id, name, until }) => ({ id, name, until }))
  };
};
