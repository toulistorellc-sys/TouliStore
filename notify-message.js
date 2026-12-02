// Vercel function: emails the store owner when a customer sends a message from the contact form.
// The message itself is already saved in Supabase (table "messages"); this only sends the alert.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.RESEND_API_KEY;
  if (!key) return res.status(200).json({ ok: false, skipped: 'RESEND_API_KEY missing' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email || '') || !String(b.body || '').trim()) return res.status(400).json({ error: 'Bad request' });
  const site = (process.env.SITE_URL || 'https://toulistore.vercel.app').replace(/\/+$/, '');
  const from = process.env.FROM_EMAIL || 'Touli Store <onboarding@resend.dev>';
  const owner = process.env.STORE_NOTIFY_EMAIL || 'toulistorellc@gmail.com';
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2 style="margin:0 0 8px">${b.kind === 'claim' ? '⚠️ New refund request' : '💬 New message'}</h2>
<p style="margin:0 0 4px"><b>${esc(String(b.name).slice(0, 120))}</b> · ${esc(b.email)} · ${esc(String(b.topic || '').slice(0, 80))}${b.order_id ? ' · Order ' + esc(String(b.order_id).slice(0, 40)) : ''}</p>
<p style="white-space:pre-wrap;background:#f6f1ea;border-radius:10px;padding:12px">${esc(String(b.body).slice(0, 2000))}</p>
<p><a href="${site}/admin#${b.kind === 'claim' ? 'claims' : 'msg'}" style="background:#ff7900;color:#fff;text-decoration:none;font-weight:700;border-radius:24px;padding:12px 22px;display:inline-block">Open in Admin</a></p></div>`;
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [owner], subject: (b.kind === 'claim' ? '⚠️ Refund request — ' : '💬 New message — ') + String(b.topic || 'Contact').slice(0, 60), html, reply_to: b.email }) });
    return res.status(200).json({ ok: r.ok });
  } catch (e) { return res.status(200).json({ ok: false }); }
};
