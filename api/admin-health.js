// Admin-only health check: tells the admin page which server settings are present.
// It returns only true/false (never the secret values).
const { S3Client, HeadBucketCommand } = require('@aws-sdk/client-s3');
const { createClient } = require('@supabase/supabase-js');
const json = (res, status, body) => res.status(status).json(body);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(res, 401, { error: 'Admin login required.' });
  const e = process.env;
  const R2_BUCKET = e.R2_BUCKET || e.R2_BUCKET_NAME;
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  // The browser sends its own (public) Supabase URL and anon key so we can tell the admin if Vercel uses different ones.
  const norm = (v) => String(v || '').trim().replace(/\/+$/, '');
  const match = { url: !!body?.url && norm(body.url) === norm(e.SUPABASE_URL), key: !!body?.key && norm(body.key) === norm(e.SUPABASE_ANON_KEY) };
  if (!e.SUPABASE_URL || !e.SUPABASE_ANON_KEY) return json(res, 500, { error: 'Supabase/R2 configuration is incomplete in Vercel.', match });
  try {
    const sb = createClient(e.SUPABASE_URL, e.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    const { data: userData, error: userError } = await sb.auth.getUser(token);
    if (userError || !userData?.user) return json(res, 401, { error: 'Admin session is not valid.', detail: String(userError?.message || 'no user').slice(0, 160), match });
    const { data: isAdmin, error: adminError } = await sb.rpc('is_admin');
    if (adminError || isAdmin !== true) return json(res, 403, { error: 'Admin access only.', detail: String(adminError?.message || 'not admin').slice(0, 160), match });

    const env = {
      SUPABASE_URL: !!e.SUPABASE_URL, SUPABASE_ANON_KEY: !!e.SUPABASE_ANON_KEY,
      R2_ACCOUNT_ID: !!e.R2_ACCOUNT_ID, R2_ACCESS_KEY_ID: !!e.R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: !!e.R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME: !!R2_BUCKET,
      R2_PUBLIC_URL: !!e.R2_PUBLIC_URL,
      RESEND_API_KEY: !!e.RESEND_API_KEY,
      PAYPAL_CLIENT_ID: !!e.PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET: !!e.PAYPAL_CLIENT_SECRET
    };

    let r2 = { ok: false, code: 'NOT_CONFIGURED' };
    if (env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET_NAME) {
      try {
        const client = new S3Client({ region: 'auto', endpoint: `https://${e.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
          credentials: { accessKeyId: e.R2_ACCESS_KEY_ID, secretAccessKey: e.R2_SECRET_ACCESS_KEY } });
        await client.send(new HeadBucketCommand({ Bucket: R2_BUCKET }));
        r2 = { ok: true };
      } catch (err) {
        const status = err?.$metadata?.httpStatusCode;
        r2 = { ok: false, code: status === 404 ? 'BUCKET_NOT_FOUND' : (status === 401 || status === 403 ? 'ACCESS_DENIED' : 'ERROR'),
               message: String(err?.name || err?.message || 'error').slice(0, 120) };
      }
    }
    return json(res, 200, { env, r2 });
  } catch (err) {
    return json(res, 500, { error: String(err?.message || err).slice(0, 200) });
  }
};
