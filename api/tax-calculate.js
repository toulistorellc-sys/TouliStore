// Stripe Tax quote for checkout. Keep STRIPE_SECRET_KEY server-side only.
// Configure STRIPE_TAX_CODE to the correct tax code for the actual products sold.
//
// Without Stripe (no STRIPE_SECRET_KEY / STRIPE_TAX_CODE), checkout uses a simple flat rate per state:
//   TAX_RATES    = "IA:7"  (default) — percent per state, comma separated, e.g. "IA:7,IL:6.25"
//                  States not listed pay 0 tax. Set TAX_RATES=none to charge no tax anywhere.
//   TAX_SHIPPING = "1" to also tax the shipping charge (default: shipping not taxed).
const STATE_CODES = { pennsylvania:'PA', iowa:'IA', 'new york':'NY', 'new jersey':'NJ', california:'CA', texas:'TX', florida:'FL', illinois:'IL', missouri:'MO', nebraska:'NE', minnesota:'MN', wisconsin:'WI' };
function flatTax(req, res) {
  const b = req.body || {}, a = b.address || {}, items = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
  const country = String(a.k || '').toLowerCase();
  if (!a.a || !a.c || !a.s || !a.z || !/united states|^us$|^usa$/i.test(country) || !items.length) return res.status(400).json({ error: 'A complete US shipping address and cart items are required.' });
  const state = (STATE_CODES[String(a.s).trim().toLowerCase()] || String(a.s).trim().toUpperCase()).slice(0, 2);
  const raw = String(process.env.TAX_RATES ?? 'IA:7').trim();
  const rates = {};
  if (raw.toLowerCase() !== 'none') raw.split(',').forEach(x => { const [s, r] = x.split(':').map(v => String(v || '').trim()); const n = Number(r); if (/^[A-Za-z]{2}$/.test(s) && n >= 0 && n < 20) rates[s.toUpperCase()] = n; });
  const pct = rates[state] || 0;
  let taxable = 0, itemsTotal = 0;
  for (const it of items) {
    const amount = Math.round(Number(it.amount)), qty = Math.max(1, Math.min(99, Math.floor(Number(it.quantity) || 1)));
    if (!Number.isFinite(amount) || amount < 0) return res.status(400).json({ error: 'Invalid cart amount' });
    taxable += amount * qty; itemsTotal += amount * qty;
  }
  const shipping = Math.max(0, Math.round(Number(b.shipping) || 0));
  if (/^(1|true|yes)$/i.test(String(process.env.TAX_SHIPPING || ''))) taxable += shipping;
  const tax = Math.round(taxable * pct / 100);
  return res.status(200).json({ calculation: '', tax_amount: tax, total: itemsTotal + shipping + tax, mode: 'flat', state, rate: pct });
}
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const key = process.env.STRIPE_SECRET_KEY, taxCode = process.env.STRIPE_TAX_CODE;
  if (!key || !taxCode) return flatTax(req, res);
  try {
    const b = req.body || {}, a = b.address || {}, items = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
    const country = String(a.k || '').toLowerCase();
    if (!a.a || !a.c || !a.s || !a.z || !/united states|^us$|^usa$/i.test(country) || !items.length) return res.status(400).json({ error: 'A complete US shipping address and cart items are required.' });
    const p = new URLSearchParams();
    p.set('currency', 'usd');
    p.set('customer_details[address][line1]', String(a.a).slice(0, 200));
    p.set('customer_details[address][city]', String(a.c).slice(0, 100));
    const states = { pennsylvania:'PA', iowa:'IA', 'new york':'NY', 'new jersey':'NJ', california:'CA', texas:'TX', florida:'FL' };
    const state = states[String(a.s).trim().toLowerCase()] || String(a.s).trim().toUpperCase();
    p.set('customer_details[address][state]', state.slice(0, 40));
    p.set('customer_details[address][postal_code]', String(a.z).slice(0, 20));
    p.set('customer_details[address][country]', 'US');
    p.set('customer_details[address_source]', 'shipping');
    p.set('tax_date', Math.floor(Date.now() / 1000));
    items.forEach((it, i) => {
      const amount = Math.round(Number(it.amount));
      const qty = Math.max(1, Math.min(99, Math.floor(Number(it.quantity) || 1)));
      if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid cart amount');
      p.set(`line_items[${i}][amount]`, String(amount * qty));
      p.set(`line_items[${i}][quantity]`, String(qty));
      p.set(`line_items[${i}][reference]`, String(it.name || `Item ${i+1}`).slice(0, 100));
      const category = String(it.category || '').toUpperCase().replace(/[^A-Z0-9]/g, '_');
      const categoryCode = process.env['STRIPE_TAX_CODE_' + category];
      p.set(`line_items[${i}][tax_code]`, categoryCode || taxCode);
      p.set(`line_items[${i}][tax_behavior]`, 'exclusive');
    });
    const shipping = Math.max(0, Math.round(Number(b.shipping) || 0));
    if (shipping > 0) {
      if (!process.env.STRIPE_TAX_SHIPPING_CODE) throw new Error('Add STRIPE_TAX_SHIPPING_CODE in Vercel to calculate shipping tax correctly.');
      p.set('shipping_cost[amount]', String(shipping));
      p.set('shipping_cost[tax_behavior]', 'exclusive');
      p.set('shipping_cost[tax_code]', process.env.STRIPE_TAX_SHIPPING_CODE);
    }
    const r = await fetch('https://api.stripe.com/v1/tax/calculations', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' }, body: p
    });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.error?.message || 'Stripe Tax calculation failed.' });
    return res.status(200).json({ calculation: data.id, tax_amount: data.tax_amount_exclusive || 0, total: data.amount_total || 0 });
  } catch (e) { return res.status(400).json({ error: e.message || 'Tax calculation failed.' }); }
};
