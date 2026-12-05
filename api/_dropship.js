// Automatic dropship forwarding — called by send-order-email.js ONLY after PayPal confirmed the payment.
// Needs (Vercel env): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (server only, never in config.js), RESEND_API_KEY.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function rest(path, opt = {}) {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '') + '/rest/v1/' + path;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return fetch(url, { ...opt, headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
}

// ---------- CJdropshipping + Prodigi (official APIs) ----------
// CJ access tokens are long-lived and CJ limits how often a new one can be requested,
// so the token is kept in the private table integration_tokens (only the server key can read it).
async function cjToken(force) {
  const key = process.env.CJ_API_KEY;
  if (!key) throw new Error('CJ_API_KEY missing');
  if (!force && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try { const r = await rest('integration_tokens?select=value,expires_at&key=eq.cj'); const [t] = r.ok ? await r.json() : [];
      if (t && t.value && (!t.expires_at || new Date(t.expires_at) > new Date(Date.now() + 3600e3))) return t.value; } catch {}
  }
  const r = await fetch('https://developers.cjdropshipping.com/api2.0/v1/authentication/getAccessToken', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: key }) });
  const d = await r.json().catch(() => ({}));
  const tok = d && d.data && d.data.accessToken;
  if (!r.ok || !d.result || !tok) throw new Error('CJ: ' + (d.message || 'could not get access token (' + r.status + ')'));
  const exp = d.data.accessTokenExpiryDate ? new Date(d.data.accessTokenExpiryDate) : new Date(Date.now() + 10 * 864e5);
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) { try { await rest('integration_tokens?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ key: 'cj', value: tok, expires_at: isNaN(exp) ? null : exp.toISOString() }) }); } catch {} }
  return tok;
}

// The SKU field holds either one CJ vid, or a JSON map from the customer's options to a vid, e.g.
//   {"Gold|7":"vid1","Silver|7":"vid2","*":"vid3"}
// Each key lists option values separated by "|"; the key whose values all appear in the order line's options wins
// (most values matched first). "*" is the fallback.
function pickVid(sku, options) {
  const raw = String(sku || '').trim();
  if (!raw.startsWith('{')) return raw;
  let map; try { map = JSON.parse(raw); } catch (e) { throw new Error('CJ SKU map is not valid JSON'); }
  const vals = String(options || '').split('·').map(x => x.split(':').slice(1).join(':').trim().toLowerCase()).filter(Boolean);
  let best = '', score = -1;
  for (const [k, vid] of Object.entries(map)) {
    if (k === '*') continue;
    const parts = k.split('|').map(x => x.trim().toLowerCase()).filter(Boolean);
    if (parts.length && parts.every(p => vals.includes(p)) && parts.length > score) { best = vid; score = parts.length; }
  }
  return String(best || map['*'] || '');
}

async function sendCJ(b, it, s, idx) {
  const vid = pickVid(s.supplier_sku, it.options);
  if (!vid) throw new Error('CJ variant ID (vid) missing or no variant matches: ' + String(it.options || '').slice(0, 120));
  const a = b.addr || {}, e = process.env;
  const body = {
    orderNumber: String(b.orderId + '-' + idx).slice(0, 50),
    shippingCountryCode: 'US', shippingCountry: 'United States', shippingProvince: a.s || '', shippingCity: a.c || '',
    shippingAddress: a.a || '', shippingZip: a.z || '', shippingCustomerName: String(a.n || '').slice(0, 50), shippingPhone: String(a.p || '').slice(0, 20),
    email: String(b.email || '').slice(0, 50), remark: [it.options, it.text ? 'Text: ' + it.text : ''].filter(Boolean).join(' | ').slice(0, 500),
    logisticName: e.CJ_LOGISTIC_NAME || 'CJPacket Ordinary', fromCountryCode: e.CJ_FROM_COUNTRY || 'CN',
    payType: Number(e.CJ_PAY_TYPE || 3),                       // 3 = create only (you pay in CJ) · 2 = pay automatically from CJ balance
    ...(e.CJ_SANDBOX === '1' ? { isSandbox: 1 } : {}),
    products: [{ vid, quantity: Number(it.qty) || 1, storeLineItemId: String(b.orderId + '-' + idx) }]
  };
  const call = tok => fetch('https://developers.cjdropshipping.com/api2.0/v1/shopping/order/createOrderV2', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CJ-Access-Token': tok, platformToken: '' }, body: JSON.stringify(body) });
  let r = await call(await cjToken()), d = await r.json().catch(() => ({}));
  if (r.status === 401 || d.code === 1600001) { r = await call(await cjToken(true)); d = await r.json().catch(() => ({})); }   // token expired → get a new one once
  if (!r.ok || !d.result) throw new Error('CJ: ' + (d.message || 'HTTP ' + r.status));
  return String((d.data && (d.data.orderId || d.data.orderNumber)) || '');
}

async function sendProdigi(b, it, s, idx) {
  if (!s.supplier_sku) throw new Error('Prodigi SKU missing — put it in the SKU field');
  if (it.hasPhoto) throw new Error('Customer photo: place this item in the Prodigi dashboard with the photo');
  if (!/^https:\/\//i.test(s.print_url || '')) throw new Error('Prodigi print file URL missing');
  const a = b.addr || {}, e = process.env;
  const base = /^(prod|production|live)$/i.test(e.PRODIGI_ENV || '') ? 'https://api.prodigi.com' : 'https://api.sandbox.prodigi.com';
  const body = {
    merchantReference: String(b.orderId), idempotencyKey: String(b.orderId + '-' + idx),
    shippingMethod: ['Budget', 'Standard', 'Express', 'Overnight'].includes(e.PRODIGI_SHIPPING) ? e.PRODIGI_SHIPPING : 'Standard',
    recipient: { name: a.n || '', email: b.email || undefined, phoneNumber: a.p || undefined,
      address: { line1: a.a || '', townOrCity: a.c || '', stateOrCounty: a.s || '', postalOrZipCode: a.z || '', countryCode: 'US' } },
    items: [{ merchantReference: String(b.orderId + '-' + idx), sku: s.supplier_sku, copies: Number(it.qty) || 1, sizing: 'fillPrintArea', assets: [{ printArea: 'default', url: s.print_url }] }]
  };
  const r = await fetch(base + '/v4.0/Orders', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': e.PRODIGI_API_KEY || '' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Prodigi: ' + (d.statusText || d.outcome || (d.failures && JSON.stringify(d.failures).slice(0, 150)) || 'HTTP ' + r.status));
  return String((d.order && d.order.id) || '');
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
    const api = ['cj', 'prodigi'].includes(s.api) ? s.api : '';
    const channels = [api, s.webhook_url && 'webhook', s.supplier_email && 'email'].filter(Boolean);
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
    let extId = '';
    if (api === 'cj') { try { extId = await sendCJ(b, it, s, idx); } catch (e) { errs.push(e.message); } }
    if (api === 'prodigi') { try { extId = await sendProdigi(b, it, s, idx); } catch (e) { errs.push(e.message); } }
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
    await rest('dropship_orders?id=eq.' + rowId, { method: 'PATCH', body: JSON.stringify({ status, detail: errs.join('; ').slice(0, 500), ...(extId ? { external_id: extId } : {}) }) });
    out.push({ product: it.name, status, detail: errs.join('; ') });
  }
  return out;
}
module.exports = { forwardDropship, cjToken };
