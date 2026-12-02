// Shippo multi-carrier rates and 4x6 shipping labels. Requires a live/test Shippo API token.
const SUPA = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
async function admin(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || !SUPA || !process.env.SUPABASE_ANON_KEY) return false;
  const h = { apikey: process.env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token };
  const u = await fetch(SUPA + '/auth/v1/user', { headers: h });
  if (!u.ok) return false;
  const r = await fetch(SUPA + '/rest/v1/rpc/is_admin', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: '{}' });
  return r.ok && (await r.json()) === true;
}
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!(await admin(req))) return res.status(403).json({ error: 'Admin access required.' });
  const token = process.env.SHIPPO_API_TOKEN;
  if (!token) return res.status(503).json({ error: 'Add SHIPPO_API_TOKEN in Vercel Environment Variables.' });
  const from = {
    name: process.env.SHIPPO_FROM_NAME, company: process.env.SHIPPO_FROM_COMPANY || 'Touli Store',
    street1: process.env.SHIPPO_FROM_STREET, city: process.env.SHIPPO_FROM_CITY,
    state: process.env.SHIPPO_FROM_STATE, zip: process.env.SHIPPO_FROM_ZIP,
    country: process.env.SHIPPO_FROM_COUNTRY || 'US', phone: process.env.SHIPPO_FROM_PHONE,
    email: process.env.SHIPPO_FROM_EMAIL
  };
  try {
    const b = req.body || {};
    const headers = { Authorization: 'ShippoToken ' + token, 'Content-Type': 'application/json', 'Shippo-API-Version': '2018-02-08' };
    if (b.action === 'rates') {
      if (!from.street1 || !from.city || !from.state || !from.zip || !from.phone || !from.email) return res.status(503).json({ error: 'Complete the SHIPPO_FROM_* sender address settings in Vercel first.' });
      const c = b.order?.customer || {}, p = b.parcel || {};
      const country = String(c.k || 'US').toLowerCase();
      const to = { name: c.n, street1: c.a, city: c.c, state: c.s, zip: c.z, country: /united states|^us$|^usa$/.test(country) ? 'US' : String(c.k).toUpperCase(), phone: c.p, email: c.e };
      const nums = ['weight','length','width','height'];
      if (!to.name || !to.street1 || !to.city || !to.state || !to.zip || !to.phone || !to.email || nums.some(k => !(Number(p[k]) > 0))) return res.status(400).json({ error: 'Customer address, phone, email, and package dimensions/weight are required.' });
      const body = { address_from: from, address_to: to, parcels: [{ length: String(p.length), width: String(p.width), height: String(p.height), distance_unit: 'in', weight: String(p.weight), mass_unit: 'lb' }], async: false };
      const r = await fetch('https://api.goshippo.com/shipments/', { method: 'POST', headers, body: JSON.stringify(body) });
      const d = await r.json(); if (!r.ok) return res.status(r.status).json({ error: d.detail || 'Shippo could not rate this shipment.' });
      const rates = (d.rates || []).filter(x => ['USPS','UPS','FedEx'].includes(x.provider)).sort((a,b) => Number(a.amount)-Number(b.amount));
      return res.status(200).json({ shipment: d.object_id, rates });
    }
    if (b.action === 'buy') {
      if (!/^rate_/.test(String(b.rate || ''))) return res.status(400).json({ error: 'Invalid Shippo rate.' });
      const r = await fetch('https://api.goshippo.com/transactions/', { method: 'POST', headers, body: JSON.stringify({ rate: b.rate, label_file_type: 'PDF_4x6', async: false, metadata: String(b.orderId || '').slice(0, 100) }) });
      const d = await r.json(); if (!r.ok || d.status !== 'SUCCESS') return res.status(r.status || 400).json({ error: d.messages?.map(x => x.text).join('; ') || d.message || 'Label purchase failed.' });
      return res.status(200).json({ label_url: d.label_url, tracking_number: d.tracking_number, carrier: d.provider, transaction: d.object_id });
    }
    return res.status(400).json({ error: 'Unknown Shippo action.' });
  } catch (e) { return res.status(500).json({ error: e.message || 'Shippo request failed.' }); }
};
