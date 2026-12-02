// Automatic dropship forwarding — called by send-order-email.js ONLY after PayPal confirmed the payment.
// Needs (Vercel env): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (server only, never in config.js), RESEND_API_KEY.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function rest(path, opt = {}) {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '') + '/rest/v1/' + path;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return fetch(url, { ...opt, headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
}

async function forwardDropship(b, paid, ctx) {
  const out = [];
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [{ skipped: 'SUPABASE_SERVICE_ROLE_KEY missing' }];
  const items = (b.items || []).slice(0, 20);
  const ids = [...new Set(items.map(i => Number(i.id)).filter(Number.isFinite))];
  if (!ids.length) return out;
  const r = await rest(`product_sources?select=*&mode=eq.dropship&auto_forward=eq.true&product_id=in.(${ids.join(',')})`);
  if (!r.ok) return [{ error: 'product_sources: ' + (await r.text()).slice(0, 200) }];
  const SRC = Object.fromEntries((await r.json()).map(x => [String(x.product_id), x]));
  const a = b.addr || {};
  const costTotal = items.reduce((n, it) => n + (SRC[String(it.id)] ? Number(SRC[String(it.id)].cost || 0) * (Number(it.qty) || 1) : 0), 0);
  if (costTotal > Number(paid) + 0.011) return [{ error: 'Supplier cost is higher than the amount paid — not forwarded' }];

  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx], s = SRC[String(it.id)];
    if (!s) continue;
    const channels = [s.webhook_url && 'webhook', s.supplier_email && 'email'].filter(Boolean);
    // claim the line first so a double call never orders twice
    const claim = await rest('dropship_orders?on_conflict=order_id,product_id,line', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ order_id: b.orderId, product_id: Number(it.id), line: idx, supplier: s.supplier || '', channel: channels.join('+') || 'none', status: channels.length ? 'pending' : 'skipped', detail: channels.length ? '' : 'No supplier email or webhook set' })
    });
    const claimed = claim.ok ? await claim.json() : [];
    if (!claimed.length) continue;
    const rowId = claimed[0].id;
    if (!channels.length) { out.push({ product: it.name, status: 'skipped' }); continue; }

    const payload = {
      reference: b.orderId, supplier: s.supplier || '', sku: s.supplier_sku || '', product: it.name, product_id: it.id,
      quantity: Number(it.qty) || 1, options: it.options || '', custom_text: it.text || '', has_customer_photo: !!it.hasPhoto,
      shipping_method: b.service || '',
      ship_to: { name: a.n || '', address: a.a || '', city: a.c || '', state: a.s || '', zip: a.z || '', country: 'US', phone: a.p || '' }
    };
    const errs = [];
    if (s.webhook_url && /^https:\/\//i.test(s.webhook_url)) {
      try { const w = await fetch(s.webhook_url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); if (!w.ok) errs.push('webhook ' + w.status); } catch (e) { errs.push('webhook ' + e.message); }
    }
    if (s.supplier_email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.supplier_email) && process.env.RESEND_API_KEY) {
      const html = `<h2>New order ${esc(b.orderId)} — please fulfil</h2><p><b>${esc(it.name)}</b> × ${payload.quantity}${s.supplier_sku ? ' · SKU/variant: ' + esc(s.supplier_sku) : ''}</p>
<p><b>Options:</b> ${esc(it.options)}</p>${it.text ? `<p><b>Engraving / text:</b> ${esc(it.text)}</p>` : ''}${it.hasPhoto ? '<p><b>Customer photo:</b> will be sent separately by Touli Store.</p>' : ''}
<p><b>Ship to:</b><br>${esc(a.n)}<br>${esc(a.a)}<br>${esc(a.c)}, ${esc(a.s)} ${esc(a.z)}<br>${esc(a.p)}</p><p>Shipping: ${esc(b.service)} · Please reply with the tracking number.</p>`;
      try { const m = await ctx.send({ from: ctx.from, to: [s.supplier_email], reply_to: ctx.owner, subject: `Order ${b.orderId} — ${it.name} × ${payload.quantity}`, html }, `ds-${b.orderId}-${idx}`); if (!m.ok) errs.push('email ' + m.status); } catch (e) { errs.push('email ' + e.message); }
    } else if (s.supplier_email) errs.push('email not sent (invalid address or RESEND_API_KEY missing)');
    const status = errs.length ? 'failed' : 'sent';
    await rest('dropship_orders?id=eq.' + rowId, { method: 'PATCH', body: JSON.stringify({ status, detail: errs.join('; ') }) });
    out.push({ product: it.name, status, detail: errs.join('; ') });
  }
  return out;
}
module.exports = { forwardDropship };
