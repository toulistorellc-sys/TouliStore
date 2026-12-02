const { S3Client, ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const { createClient } = require('@supabase/supabase-js');
const json = (res, status, body) => res.status(status).json(body);

// Fichye ki pi nouvo pase sa a pa janm touche (yon upload ki poko sove nan baz done a).
const MIN_AGE_MS = 60 * 60 * 1000;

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
    const mode = body?.mode === 'delete' ? 'delete' : 'scan';

    // 1) Foto ki toujou itilize nan baz done a (tout pwodwi, aktif oswa pa).
    const { data: rows, error: dbErr } = await sb.from('products').select('img');
    if (dbErr) return json(res, 500, { error: 'Could not read products: ' + dbErr.message });
    const base = R2_PUBLIC_URL.replace(/\/+$/, '');
    const used = new Set();
    // Foto ki nan paramèt sit la (ex: hero_img) pa dwe janm efase kòm 'orphan'.
    const { data: sets } = await sb.from('settings').select('value').like('value', base + '/%');
    const urls = [...(rows || []).map(r => r.img), ...(sets || []).map(r => r.value)];
    for (const u0 of urls) {
      const u = String(u0 || '');
      if (u.startsWith(base + '/')) { try { used.add(decodeURIComponent(u.slice(base.length + 1))); } catch {} }
    }

    // 2) Tout fichye ki nan folder products/ nan R2.
    const client = new S3Client({ region: 'auto', endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
    const all = []; let token2;
    do {
      const out = await client.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, Prefix: 'products/', ContinuationToken: token2 }));
      all.push(...(out.Contents || []));
      token2 = out.IsTruncated ? out.NextContinuationToken : undefined;
    } while (token2);

    const now = Date.now();
    const orphans = all.filter(o => o.Key && !used.has(o.Key) && now - new Date(o.LastModified).getTime() > MIN_AGE_MS);
    const sum = a => a.reduce((s, o) => s + (o.Size || 0), 0);
    const result = { total: all.length, totalBytes: sum(all), used: all.length - orphans.length,
      orphans: orphans.length, orphanBytes: sum(orphans), deleted: 0, freedBytes: 0 };

    if (mode === 'delete' && orphans.length) {
      for (let i = 0; i < orphans.length; i += 1000) {
        const chunk = orphans.slice(i, i + 1000);
        const out = await client.send(new DeleteObjectsCommand({ Bucket: R2_BUCKET,
          Delete: { Objects: chunk.map(o => ({ Key: o.Key })), Quiet: false } }));
        const ok = new Set((out.Deleted || []).map(d => d.Key));
        result.deleted += ok.size;
        result.freedBytes += sum(chunk.filter(o => ok.has(o.Key)));
      }
    }
    return json(res, 200, result);
  } catch (e) {
    return json(res, 500, { error: 'R2 cleanup failed.', detail: String(e.message || e) });
  }
};
