const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { createClient } = require('@supabase/supabase-js');
const { randomUUID } = require('crypto');
const json = (res, status, body) => res.status(status).json(body);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  // Customer photo of a paid order → R2 (keeps it out of the Supabase database)
  if (body && body.purpose === 'order') return orderPhoto(req, res, body, token);
  if (!token) return json(res, 401, { error: 'Admin login required.' });
  const { SUPABASE_URL, SUPABASE_ANON_KEY, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL } = process.env;
  const R2_BUCKET = process.env.R2_BUCKET || process.env.R2_BUCKET_NAME;
  if (![SUPABASE_URL, SUPABASE_ANON_KEY, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL].every(Boolean)) {
    return json(res, 500, { error: 'Supabase/R2 configuration is incomplete in Vercel.' });
  }
  try {
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    const { data: userData, error: userError } = await sb.auth.getUser(token);
    if (userError || !userData?.user) return json(res, 401, { error: 'Admin session is not valid.' });
    const { data: isAdmin, error: adminError } = await sb.rpc('is_admin');
    if (adminError || isAdmin !== true) return json(res, 403, { error: 'Admin access only.' });
    const contentType = body?.contentType, size = Number(body?.size || 0);
    if (contentType !== 'image/webp') return json(res, 400, { error: 'Only WebP photos are accepted.' });
    if (!Number.isFinite(size) || size < 1 || size > 8 * 1024 * 1024) return json(res, 413, { error: 'Photo must be smaller than 8 MB.' });
    const key = `products/${randomUUID()}.webp`;
    const client = new S3Client({ region: 'auto', endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
    const command = new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: contentType });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
    const publicBase = R2_PUBLIC_URL.replace(/\/+$/, '');
    const publicUrl = `${publicBase}/${key.split('/').map(encodeURIComponent).join('/')}`;
    return json(res, 200, { uploadUrl, publicUrl, key });
  } catch (e) {
    return json(res, 500, { error: 'Could not create the R2 upload link.', detail: String(e.message || e) });
  }
};

// ---- Customer photos (orders/ folder — the R2 cleanup only scans products/, so these are never deleted) ----
// Allowed for: an admin, OR the customer of a real order (order id + the email used for that order).
async function orderPhoto(req, res, body, token) {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL } = process.env;
  const R2_BUCKET = process.env.R2_BUCKET || process.env.R2_BUCKET_NAME;
  if (![SUPABASE_URL, SUPABASE_ANON_KEY, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL].every(Boolean))
    return json(res, 503, { error: 'R2 is not configured.' });
  const type = String(body.contentType || ''), size = Number(body.size || 0);
  const ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' }[type];
  if (!ext) return json(res, 400, { error: 'Only JPEG, WebP or PNG photos.' });
  if (!Number.isFinite(size) || size < 1 || size > 5 * 1024 * 1024) return json(res, 413, { error: 'Photo must be smaller than 5 MB.' });
  const orderId = String(body.orderId || '');
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(orderId)) return json(res, 400, { error: 'Bad order id.' });
  const base = SUPABASE_URL.replace(/\/+$/, '');
  let allowed = false;
  try {
    if (token) {
      const h = { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
      const r = await fetch(base + '/rest/v1/rpc/is_admin', { method: 'POST', headers: h, body: '{}' });
      allowed = r.ok && (await r.json()) === true;
    }
    if (!allowed) {
      const email = String(body.email || '').trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: 'Bad email.' });
      const r = await fetch(base + '/rest/v1/rpc/track_order', { method: 'POST',
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_id: orderId, p_email: email }) });
      const d = r.ok ? await r.json() : null;
      allowed = !!(d && typeof d === 'object');
    }
  } catch { allowed = false; }
  if (!allowed) return json(res, 403, { error: 'Order not found.' });
  try {
    const key = `orders/${new Date().toISOString().slice(0, 7)}/${orderId}-${randomUUID()}.${ext}`;
    const client = new S3Client({ region: 'auto', endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
    const uploadUrl = await getSignedUrl(client, new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: type }), { expiresIn: 300 });
    const publicUrl = `${R2_PUBLIC_URL.replace(/\/+$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`;
    return json(res, 200, { uploadUrl, publicUrl, key });
  } catch (e) {
    return json(res, 500, { error: 'Could not create the R2 upload link.', detail: String(e.message || e) });
  }
}
