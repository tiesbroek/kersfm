// De indeling van het DJ-menu, per DJ-naam, zodat hij op elke computer hetzelfde is.
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = function createLayouts({ dir = process.env.DATA_DIR || path.join(os.tmpdir(), 'kersfm-data') } = {}) {
  const file = path.join(dir, 'layouts.json');
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const key = name => 'dj:' + String(name).toLowerCase();
  return {
    get: name => all[key(name)] || null,
    set(name, layout) {
      if (!layout || typeof layout !== 'object' || JSON.stringify(layout).length > 5000) return;
      if (!(key(name) in all) && Object.keys(all).length >= 100) return;
      all[key(name)] = layout;
      try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(all)); }
      catch (err) { console.error('Bewaren mislukt:', err.message); }
    }
  };
};
