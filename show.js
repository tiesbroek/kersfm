// Alles rond de show: schema, DJ-profielen, nummer van de week, poll, quiz, shoutouts en statistieken.
const fs = require('fs');
const os = require('os');
const path = require('path');

const norm = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

module.exports = function createShow({ broadcast, dir = process.env.DATA_DIR || path.join(os.tmpdir(), 'kersfm-data') }) {
  const file = path.join(dir, 'show.json');
  const db = { schedule: [], profiles: [], scores: {}, stats: [], weekSong: null, nextId: 1 };
  try { Object.assign(db, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {}
  function save() {
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(db)); }
    catch (err) { console.error('Bewaren mislukt:', err.message); }
  }

  let poll = null;           // { id, question, options, votes: { luisteraar: keuze }, open }
  let quiz = null;           // { answer, started, winner }
  let session = null;        // statistieken van de lopende uitzending
  let shouts = [];
  let reacts = [], lastParty = 0;

  // ---------- wat iedereen ziet ----------
  const upcoming = () => db.schedule.filter(s => s.start + 2 * 3600e3 > Date.now()).sort((a, b) => a.start - b.start);
  const scoreboard = () => Object.values(db.scores).sort((a, b) => b.points - a.points).slice(0, 10);
  const publicData = () => ({ type: 'show', schedule: upcoming(), profiles: db.profiles, weekSong: db.weekSong, scores: scoreboard() });
  const pollFor = voter => ({
    type: 'poll',
    poll: poll && {
      id: poll.id, question: poll.question, open: poll.open,
      options: poll.options.map((text, i) => ({ text, votes: Object.values(poll.votes).filter(v => v === i).length })),
      mine: Object.hasOwn(poll.votes, voter) ? poll.votes[voter] : null
    }
  });
  const quizMsg = () => ({ type: 'quiz', active: !!quiz });
  const changed = () => { save(); broadcast(() => publicData()); };
  const pollChanged = () => broadcast(ws => pollFor(ws.voter));

  // quiz: antwoord is "Artiest - Titel"; alleen de titel raden is al goed
  const answers = answer => {
    const title = answer.split(/\s[-–]\s/).slice(1).join(' ');
    return [norm(answer), norm(title)].filter(a => a.length >= 2);
  };

  return {
    publicData,
    pollFor,
    quizMsg,
    quizActive: () => !!quiz,
    shouts: () => ({ type: 'shouts', shouts }),
    stats: () => ({ type: 'stats', stats: db.stats }),
    weekSong: () => db.weekSong,

    // geeft de winnaar terug als dit chatbericht het goede antwoord is
    guess(text, name, voter, isDj) {
      if (!quiz || isDj) return null;
      const said = ` ${norm(text)} `;
      if (!answers(quiz.answer).some(a => said.includes(` ${a} `))) return null;
      const answer = quiz.answer;
      quiz = null;
      const score = db.scores[voter] || (db.scores[voter] = { name, points: 0 });
      score.name = name;
      score.points++;
      changed();
      broadcast(() => quizMsg());
      return { name, answer };
    },

    vote(id, choice, voter) {
      if (!poll?.open || poll.id !== id || !Number.isInteger(choice) || !poll.options[choice]) return;
      poll.votes[voter] = choice;
      pollChanged();
    },

    shout(name, text) {
      shouts.push({ id: db.nextId++, name, text });
      if (shouts.length > 30) shouts.shift();
      broadcast(() => ({ type: 'shouts', shouts }), true);
    },

    // kersenregen als er tegelijk veel reacties zijn
    react(emoji) {
      const now = Date.now();
      reacts = reacts.filter(t => now - t < 10000);
      reacts.push(now);
      if (session) {
        session.reactions++;
        if (session.current) session.tracks[session.current] = (session.tracks[session.current] || 0) + 1;
      }
      if (reacts.length >= 10 && now - lastParty > 60000) {
        lastParty = now;
        reacts = [];
        broadcast(() => ({ type: 'party' }));
      }
    },

    // ---------- statistieken ----------
    liveStart(dj) { session = { dj, start: Date.now(), peak: 0, reactions: 0, tracks: {}, current: null }; },
    track(title, listeners) {
      if (!session) return;
      session.peak = Math.max(session.peak, listeners);
      if (title) { session.current = title; session.tracks[title] ??= 0; }
    },
    listeners(n) { if (session) session.peak = Math.max(session.peak, n); },
    liveStop() {
      if (!session) return;
      const { dj, start, peak, reactions, tracks } = session;
      session = null;
      quiz = null;
      broadcast(() => quizMsg());
      if (Date.now() - start < 30000) return;   // te kort om te tellen
      db.stats.unshift({
        dj, start, minutes: Math.max(1, Math.round((Date.now() - start) / 60000)), peak, reactions,
        songs: Object.keys(tracks).length,
        top: Object.entries(tracks).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([title, count]) => ({ title, count }))
      });
      db.stats.length = Math.min(db.stats.length, 20);
      save();
      broadcast(() => ({ type: 'stats', stats: db.stats }), true);
    },

    // ---------- alleen voor DJ's ----------
    dj(msg, name, title) {
      switch (msg.type) {
        case 'poll-start': {
          const question = clean(msg.question, 100);
          const options = (Array.isArray(msg.options) ? msg.options : []).map(o => clean(o, 40)).filter(Boolean).slice(0, 4);
          if (!question || options.length < 2) return 'Vul een vraag en minstens twee keuzes in.';
          poll = { id: db.nextId++, question, options, votes: {}, open: true };
          return pollChanged();
        }
        case 'poll-close': if (poll) { poll.open = false; pollChanged(); } return;
        case 'poll-remove': poll = null; return pollChanged();
        case 'quiz-start': {
          const answer = clean(msg.answer, 100) || title;
          if (!answers(answer || '').length) return 'Vul het goede antwoord in.';
          quiz = { answer };
          return broadcast(() => quizMsg());
        }
        case 'quiz-stop': quiz = null; return broadcast(() => quizMsg());
        case 'scores-reset': db.scores = {}; return changed();
        case 'shout-done':
          shouts = shouts.filter(s => s.id !== msg.id);
          return broadcast(() => ({ type: 'shouts', shouts }), true);
        case 'schedule-add': {
          const start = Number(msg.start);
          const what = clean(msg.title, 80);
          if (!what || !Number.isFinite(start) || start < Date.now() - 3600e3) return 'Kies een moment in de toekomst en geef de show een naam.';
          if (upcoming().length >= 30) return 'Het schema is vol.';
          db.schedule = [...upcoming(), { id: db.nextId++, start, title: what, dj: clean(msg.dj, 24) || name }];
          return changed();
        }
        case 'schedule-delete': db.schedule = db.schedule.filter(s => s.id !== msg.id); return changed();
        case 'profile-save': {
          const photo = String(msg.photo || '');
          const old = db.profiles.find(p => p.name === name);
          if (photo && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 60000)) return 'Die foto is te groot of geen plaatje.';
          if (!old && db.profiles.length >= 20) return 'Er zijn al 20 profielen.';
          const profile = { name, about: clean(msg.about, 200), music: clean(msg.music, 80), photo: photo || old?.photo || '' };
          db.profiles = [...db.profiles.filter(p => p.name !== name), profile];
          return changed();
        }
        case 'profile-delete': db.profiles = db.profiles.filter(p => p.name !== msg.name); return changed();
        case 'week-set': {
          const song = clean(msg.title, 100);
          db.weekSong = song || null;
          return changed();
        }
      }
    }
  };
};
module.exports.norm = norm;
