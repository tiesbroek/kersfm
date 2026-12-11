// Top 10: luisteraars stemmen op nummers. Bewaard in een bestand (DATA_DIR).
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_VOTES = 5;      // stemmen per luisteraar
// per netwerk 5x zoveel, zodat verzonnen ID's de lijst niet kunnen vullen
const MAX_SONGS = 200;

module.exports = function createTop10({ name = 'top10', size = 10, maxVotes = MAX_VOTES,
  dir = process.env.DATA_DIR || path.join(os.tmpdir(), 'kersfm-data') } = {}) {
  const file = path.join(dir, name + '.json');
  let songs = [];   // { id, title, votes: { luisteraar: ip } }
  let nextId = 1;
  try {
    songs = JSON.parse(fs.readFileSync(file, 'utf8'));
    nextId = Math.max(0, ...songs.map(s => s.id)) + 1;
  } catch {}

  function save() {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(songs));
    } catch (err) { console.error('Top 10 bewaren mislukt:', err.message); }
  }
  const key = title => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const count = s => Object.keys(s.votes).length;
  const used = voter => songs.filter(s => Object.hasOwn(s.votes, voter)).length;
  const usedByIp = ip => songs.reduce((n, s) => n + Object.values(s.votes).filter(v => v === ip).length, 0);

  function add(song, voter, ip) {
    if (Object.hasOwn(song.votes, voter)) return null;
    if (used(voter) >= maxVotes) return `Je hebt al ${maxVotes} stemmen uitgebracht. Haal er eerst een weg.`;
    if (usedByIp(ip) >= maxVotes * 5) return 'Er komen te veel stemmen vanaf jouw netwerk.';
    song.votes[voter] = ip;
    save();
    return null;
  }

  return {
    // nieuw nummer (of hetzelfde nummer nog eens): geeft een foutmelding terug of null
    nominate(title, voter, ip) {
      const k = key(title);
      if (k.length < 3) return 'Typ de artiest en de titel.';
      let song = songs.find(s => key(s.title) === k);
      if (song) return Object.hasOwn(song.votes, voter) ? 'Daar heb je al op gestemd.' : add(song, voter, ip);
      if (songs.length >= MAX_SONGS) songs = songs.filter(s => count(s) > 0);
      if (songs.length >= MAX_SONGS) return 'De stemlijst is vol.';
      song = { id: nextId, title, votes: {} };
      const error = add(song, voter, ip);
      if (error) return error;
      nextId++;
      songs.push(song);
      save();
      return null;
    },
    toggle(id, voter, ip) {
      const song = songs.find(s => s.id === id);
      if (!song) return null;
      if (!Object.hasOwn(song.votes, voter)) return add(song, voter, ip);
      delete song.votes[voter];
      if (!count(song)) songs = songs.filter(s => s !== song);
      save();
      return null;
    },
    remove(id) { songs = songs.filter(s => s.id !== id); save(); },
    reset() { songs = []; save(); },
    // de populairste; bij gelijke stand wint wie er het eerst stond
    list(voter) {
      return [...songs].sort((a, b) => count(b) - count(a) || a.id - b.id).slice(0, size)
        .map(s => ({ id: s.id, title: s.title, votes: count(s), mine: Object.hasOwn(s.votes, voter) }));
    }
  };
};
