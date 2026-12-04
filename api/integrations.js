// Admin-only: shows which delivery / dropshipping services are connected, tests each API key,
// and looks up a tracking number through Shippo. Secrets stay in Vercel; only true/false is returned.
const { cjToken } = require('./_dropship');
const SUPA = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');

async function isAdmin(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || !SUPA || !process.env.SUPABASE_ANON_KEY) return false;
  const h = { apikey: process.env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token };
  const u = await fetch(SUPA + '/auth/v1/user', { headers: h });
  if (!u.ok) return false;
  const r = await fetch(SUPA + '/rest/v1/rpc/is_admin', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: '{}' });
  return r.ok && (await r.json()) === true;
}

// Which Vercel variables each service needs (names only — never the values)
const NEEDS = {
  shippo:  { req: ['SHIPPO_API_TOKEN', 'SHIPPO_FROM_NAME', 'SHIPPO_FROM_STREET', 'SHIPPO_FROM_CITY', 'SHIPPO_FROM_STATE', 'SHIPPO_FROM_ZIP', 'SHIPPO_FROM_PHONE', 'SHIPPO_FROM_EMAIL'], opt: ['SHIPPO_FROM_COMPANY', 'SHIPPO_FROM_COUNTRY'] },
  usps:    { req: ['USPS_CLIENT_ID', 'USPS_CLIENT_SECRET'], opt: ['USPS_ENV'] },
  ups:     { req: ['UPS_CLIENT_ID', 'UPS_CLIENT_SECRET', 'UPS_ACCOUNT_NUMBER'], opt: ['UPS_ENV'] },
  fedex:   { req: ['FEDEX_CLIENT_ID', 'FEDEX_CLIENT_SECRET', 'FEDEX_ACCOUNT_NUMBER'], opt: ['FEDEX_ENV'] },
  cj:      { req: ['CJ_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'], opt: ['CJ_LOGISTIC_NAME', 'CJ_FROM_COUNTRY', 'CJ_PAY_TYPE', 'CJ_SANDBOX'] },
  prodigi: { req: ['PRODIGI_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'], opt: ['PRODIGI_ENV', 'PRODIGI_SHIPPING'] }
};
const has = k => !!String(process.env[k] || '').trim();
const live = v => /^(prod|production|live)$/i.test(String(v || ''));

async function test(svc) {
  const e = process.env;
  const miss = NEEDS[svc].req.filter(k => !has(k));
  if (miss.length) return { ok: false, code: 'MISSING', missing: miss };
  const say = async (r, label) => {
    if (r.ok) return { ok: true, mode: label };
    let msg = ''; try { const d = await r.json(); msg = d.error_description || d.detail || d.message || d.error || (d.errors && d.errors[0] && (d.errors[0].message || d.errors[0].code)) || (d.response && d.response.errors && d.response.errors[0] && d.response.errors[0].message) || ''; } catch {}
    return { ok: false, code: r.status === 401 || r.status === 403 ? 'BAD_KEY' : 'HTTP_' + r.status, message: String(msg).slice(0, 200), mode: label };
  };
  if (svc === 'shippo') {
    const r = await fetch('https://api.goshippo.com/carrier_accounts/?results=50', { headers: { Authorization: 'ShippoToken ' + e.SHIPPO_API_TOKEN } });
    const out = await say(r, /^shippo_test_/.test(e.SHIPPO_API_TOKEN) ? 'test' : 'live');
    if (out.ok) { try { const d = await r.json(); out.carriers = [...new Set((d.results || []).filter(x => x.active).map(x => x.carrier))]; } catch {} }
    return out;
  }
  if (svc === 'usps') {
    const base = live(e.USPS_ENV) ? 'https://apis.usps.com' : 'https://apis-tem.usps.com';
    return say(await fetch(base + '/oauth2/v3/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: e.USPS_CLIENT_ID, client_secret: e.USPS_CLIENT_SECRET, grant_type: 'client_credentials' }) }), live(e.USPS_ENV) ? 'live' : 'test');
  }
  if (svc === 'ups') {
    const base = live(e.UPS_ENV) ? 'https://onlinetools.ups.com' : 'https://wwwcie.ups.com';
    return say(await fetch(base + '/security/v1/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-merchant-id': e.UPS_ACCOUNT_NUMBER, Authorization: 'Basic ' + Buffer.from(e.UPS_CLIENT_ID + ':' + e.UPS_CLIENT_SECRET).toString('base64') }, body: 'grant_type=client_credentials' }), live(e.UPS_ENV) ? 'live' : 'test');
  }
  if (svc === 'fedex') {
    const base = live(e.FEDEX_ENV) ? 'https://apis.fedex.com' : 'https://apis-sandbox.fedex.com';
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: e.FEDEX_CLIENT_ID, client_secret: e.FEDEX_CLIENT_SECRET }).toString();
    return say(await fetch(base + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }), live(e.FEDEX_ENV) ? 'live' : 'test');
  }
  if (svc === 'cj') {
    try { await cjToken(true); return { ok: true, mode: e.CJ_SANDBOX === '1' ? 'test' : 'live', payType: Number(e.CJ_PAY_TYPE || 3) }; }
    catch (err) { return { ok: false, code: 'BAD_KEY', message: String(err.message || err).slice(0, 200) }; }
  }
  if (svc === 'prodigi') {
    const base = live(e.PRODIGI_ENV) ? 'https://api.prodigi.com' : 'https://api.sandbox.prodigi.com';
    return say(await fetch(base + '/v4.0/Orders?top=1', { headers: { 'X-API-Key': e.PRODIGI_API_KEY } }), live(e.PRODIGI_ENV) ? 'live' : 'test');
  }
  return { ok: false, code: 'UNKNOWN' };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    if (!(await isAdmin(req))) return res.status(403).json({ error: 'Admin access only.' });
    let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};
    if (b.action === 'status') {
      const out = {};
      for (const [k, v] of Object.entries(NEEDS)) out[k] = { missing: v.req.filter(x => !has(x)), optional: v.opt.filter(x => has(x)) };
      return res.status(200).json({ services: out });
    }
    if (b.action === 'test') {
      if (!NEEDS[b.service]) return res.status(400).json({ error: 'Unknown service' });
      return res.status(200).json(await test(b.service));
    }
    if (b.action === 'track') {
      if (!has('SHIPPO_API_TOKEN')) return res.status(503).json({ error: 'Add SHIPPO_API_TOKEN in Vercel to track packages.' });
      const carrier = String(b.carrier || '').toLowerCase().replace(/[^a-z_]/g, ''), num = String(b.number || '').replace(/[^A-Za-z0-9]/g, '');
      if (!['usps', 'ups', 'fedex', 'dhl_express'].includes(carrier) || num.length < 6) return res.status(400).json({ error: 'Carrier or tracking number is not valid.' });
      const r = await fetch(`https://api.goshippo.com/tracks/${carrier}/${encodeURIComponent(num)}`, { headers: { Authorization: 'ShippoToken ' + process.env.SHIPPO_API_TOKEN } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(r.status).json({ error: d.detail || 'Tracking lookup failed.' });
      const s = d.tracking_status || {};
      return res.status(200).json({ status: s.status || 'UNKNOWN', detail: s.status_details || '', date: s.status_date || '', eta: d.eta || '',
        location: s.location ? [s.location.city, s.location.state].filter(Boolean).join(', ') : '',
        history: (d.tracking_history || []).slice(-12).reverse().map(h => ({ status: h.status, detail: h.status_details, date: h.status_date, where: h.location ? [h.location.city, h.location.state].filter(Boolean).join(', ') : '' })) });
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (err) { return res.status(500).json({ error: String(err.message || err).slice(0, 200) }); }
};
