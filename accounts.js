// DJ-accounts: elke DJ een eigen wachtwoord. DJ_PASSWORD blijft het hoofdwachtwoord (beheerder).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const hash = (password, salt) => crypto.scryptSync(String(password), salt, 32);
const sha = v => crypto.createHash('sha256').update(String(v)).digest();

module.exports = function createAccounts({ master, dir = process.env.DATA_DIR || path.join(os.tmpdir(), 'kersfm-data') }) {
  const file = path.join(dir, 'djs.json');
  let list = [];                              // { id, name, salt, hash } – nooit het wachtwoord zelf
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const secret = crypto.randomBytes(32);
  function save() {
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(list), { mode: 0o600 }); }
    catch (err) { console.error('Bewaren mislukt:', err.message); }
  }
  const find = name => list.find(a => a.name.toLowerCase() === String(name).toLowerCase());
  const token = id => `${id}.${crypto.createHmac('sha256', secret).update(id).digest('hex')}`;

  return {
    names: () => list.map(a => ({ id: a.id, name: a.name })),
    token,
    validToken(value) {
      const id = String(value || '').split('.')[0];
      if (id !== 'hoofd' && !list.some(a => a.id === id)) return false;
      return crypto.timingSafeEqual(sha(value), sha(token(id)));
    },
    login(name, password) {
      if (crypto.timingSafeEqual(sha(password), sha(master))) return { id: 'hoofd', head: true };
      const account = find(name);
      if (account && crypto.timingSafeEqual(hash(password, account.salt), Buffer.from(account.hash, 'hex'))) {
        return { id: account.id, name: account.name, head: false };
      }
      return null;
    },
    // nieuw account, of nieuw wachtwoord voor een bestaande naam
    set(name, password) {
      if (!name) return 'Vul een DJ-naam in.';
      if (String(password).length < 8) return 'Kies een wachtwoord van minstens 8 tekens.';
      let account = find(name);
      if (!account) {
        if (list.length >= 30) return 'Er zijn al 30 DJ\'s.';
        account = { id: crypto.randomBytes(6).toString('hex'), name };
        list.push(account);
      }
      account.salt = crypto.randomBytes(16).toString('hex');
      account.hash = hash(password, account.salt).toString('hex');
      save();
    },
    remove(id) {
      list = list.filter(a => a.id !== id);
      save();
    }
  };
};
