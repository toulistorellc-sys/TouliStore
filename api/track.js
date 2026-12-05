// Counts one visit per browser session, tagged with the visitor's country / state / city.
// Location comes free from the host's headers (Vercel or Cloudflare) — no extra service, no per-visit row.
// Supabase stores ONE small row per day + place (see SUPABASE-UPDATE-V11.sql).
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor|uptime/i;
const dec = (v) => { try { return decodeURIComponent(String(v || '')); } catch { return String(v || ''); } };
const pick = (...v) => { for (const x of v) { const s = Array.isArray(x) ? x[0] : x; if (s) return String(s); } return ''; };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const e = process.env, h = req.headers;
  // Daily Vercel cron (vercel.json): one tiny read so the free Supabase project is never paused for inactivity.
  if (req.method === 'GET' && /vercel-cron/i.test(String(h['user-agent'] || ''))) {
    if (!e.SUPABASE_URL || !e.SUPABASE_ANON_KEY) return res.status(200).json({ ok: false, why: 'Supabase env missing' });
    try {
      const r = await fetch(String(e.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/settings?select=key&limit=1', { headers: { apikey: e.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + e.SUPABASE_ANON_KEY } });
      return res.status(200).json({ ok: r.ok, status: r.status });
    } catch (err) { return res.status(200).json({ ok: false, why: String(err.message || err).slice(0, 120) }); }
  }
  if (req.method !== 'POST') return res.status(405).end();
  if (BOT.test(String(h['user-agent'] || '')) || !e.SUPABASE_URL || !e.SUPABASE_ANON_KEY) return res.status(204).end();
  const country = pick(h['x-vercel-ip-country'], h['cf-ipcountry']).toUpperCase();
  const region = dec(pick(h['x-vercel-ip-country-region'], h['cf-region-code'], h['cf-region']));
  const city = dec(pick(h['x-vercel-ip-city'], h['cf-ipcity']));
  try {
    await fetch(String(e.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/rpc/track_visit', {
      method: 'POST',
      headers: { apikey: e.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + e.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_country: /^[A-Z]{2}$/.test(country) && country !== 'XX' && country !== 'T1' ? country : '', p_region: region, p_city: city })
    });
  } catch {}
  res.status(204).end();
};
