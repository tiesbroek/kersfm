// Berichtje in een Discord-kanaal als een DJ live gaat (via een webhook uit DISCORD_WEBHOOK).
module.exports = function createDiscord({ webhook = process.env.DISCORD_WEBHOOK,
  site = process.env.SITE_URL || (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : process.env.RENDER_EXTERNAL_URL) } = {}) {
  const ok = /^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\//.test(String(webhook || '')) || process.env.DISCORD_TEST === '1';
  let last = 0;
  return async function announce(dj) {
    if (!ok || Date.now() - last < 10 * 60000) return;   // niet bij elke herstart opnieuw
    last = Date.now();
    try {
      const r = await fetch(webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: `🔴 DJ ${dj} is nu live op KersFM! 🍒${site ? `\n${site}` : ''}`, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(8000)
      });
      if (!r.ok) console.error('Discord-melding mislukt:', r.status);
    } catch (err) { console.error('Discord-melding mislukt:', err.message); }
  };
};
