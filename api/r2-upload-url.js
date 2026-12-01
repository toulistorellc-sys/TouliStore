const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { createClient } = require('@supabase/supabase-js');
const { randomUUID } = require('crypto');
const json = (res, status, body) => res.status(status).json(body);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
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
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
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
