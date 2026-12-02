const { createClient } = require('@supabase/supabase-js');
const json = (res, status, body) => res.status(status).json(body);
const LANGS = { fr: 'French', en: 'English', es: 'Spanish' };
module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(res, 401, { error: 'Admin login required.' });
  const { SUPABASE_URL, SUPABASE_ANON_KEY, ANTHROPIC_API_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return json(res, 500, { error: 'Supabase configuration is incomplete in Vercel.' });
  if (!ANTHROPIC_API_KEY) return json(res, 500, { error: 'Add ANTHROPIC_API_KEY in Vercel Environment Variables.' });
  try {
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: u, error: ue } = await sb.auth.getUser(token);
    if (ue || !u?.user) return json(res, 401, { error: 'Admin session is not valid.' });
    const { data: isAdmin, error: ae } = await sb.rpc('is_admin');
    if (ae || isAdmin !== true) return json(res, 403, { error: 'Admin access only.' });
    let body = req.body; if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-12)
      .filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').map(m => ({ role: m.role, content: m.content.slice(0, 4000) }));
    if (!msgs.length || msgs[0].role !== 'user') return json(res, 400, { error: 'Invalid request.' });
    const system = `You are the admin assistant for the online store of Fortune Studio LLC (personalized gifts). Reply in ${LANGS[body.lang] || 'English'}, concisely. Help with product descriptions, translations (French, English, Spanish), promo texts and store copy.
When you propose text to save, add at the very end ONE fenced block named actions containing a JSON array. Allowed items: {"type":"descr","id":<product id>,"value":"..."} and {"type":"setting","key":"announce|banner_title|banner_sub|hero_eyebrow|hero_btn","value":"..."}. Never invent product ids. Omit the block if nothing should be saved.
Store context: ${JSON.stringify(body.context || {}).slice(0, 6000)}`;
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 1200, system, messages: msgs }) });
    const d = await r.json();
    if (!r.ok) return json(res, 502, { error: d?.error?.message || 'AI request failed.' });
    let text = (d.content || []).map(c => c.text || '').join('').trim(), actions = [];
    const m = text.match(/```actions\s*([\s\S]*?)```/);
    if (m) { try { actions = JSON.parse(m[1]); } catch {} text = text.replace(m[0], '').trim(); }
    return json(res, 200, { text, actions: Array.isArray(actions) ? actions.slice(0, 6) : [] });
  } catch (e) { return json(res, 500, { error: 'Assistant error.', detail: String(e.message || e) }); }
};
