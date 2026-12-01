const { S3Client, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { createClient } = require('@supabase/supabase-js');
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
    const publicUrl = String(body?.publicUrl || '');
    const base = R2_PUBLIC_URL.replace(/\/+$/, '');
    if (!publicUrl.startsWith(base + '/')) return json(res, 400, { error: 'Photo URL is not from the configured R2 bucket.' });

    const key = decodeURIComponent(publicUrl.slice(base.length + 1));
    // Limit deletion to the product image folder; never accept arbitrary bucket keys.
    if (!key.startsWith('products/') || key.includes('..') || key.includes('\\')) {
      return json(res, 400, { error: 'Only photos in the products folder can be deleted.' });
    }

    const client = new S3Client({
      region: 'auto',
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY }
    });
    await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    return json(res, 200, { ok: true });
  } catch (e) {
    return json(res, 500, { error: 'Could not delete the photo from R2.', detail: String(e.message || e) });
  }
};
