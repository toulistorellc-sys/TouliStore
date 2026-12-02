// Commit a Stripe Tax calculation after the payment provider confirms payment.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const key = process.env.STRIPE_SECRET_KEY;
  const { calculation, orderId } = req.body || {};
  if (!key || !/^taxcalc_/.test(String(calculation || '')) || !orderId) return res.status(400).json({ error: 'Missing or invalid tax calculation/order reference.' });
  try {
    const p = new URLSearchParams({ calculation, reference: String(orderId).slice(0, 200), posted_at: String(Math.floor(Date.now()/1000)) });
    const r = await fetch('https://api.stripe.com/v1/tax/transactions/create_from_calculation', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' }, body: p
    });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.error?.message || 'Could not commit tax transaction.' });
    return res.status(200).json({ ok: true, transaction: data.id });
  } catch (e) { return res.status(500).json({ error: 'Tax commit failed.' }); }
};
