// CAP24 Media Dashboard · open test programme (test.cap24.org/api/*)
//
// The open page at test.cap24.org needs no sign-in and sends nothing by default.
// An organisation that JOINS the test programme (form + consent) gets a random participant id,
// kept in its browser. Only then does the page send, per test:
//   whether the alert passed the CAP 1.2 checks, error and warning counts, status and msgType
//   (enumerated values only), a "did it look right?" rating, and pictures/comments it chooses to send.
// NEVER the alert text or XML.
//
// Green Media Foundation sees everything in the signed-in dashboard (cap24.org/test/dashboard/).
// WMO and ITU reviewers see results by organisation, as the consent text says. Contact details stay with GMF.
//
// Bindings: TESTDB (D1, tables below are created on first use), CAPTURES (R2 bucket for pictures).

export const CONSENT_VERSION = '2026-12-v1';
export const CONSENT_TEXT = 'I agree that Green Media Foundation records, for my organisation: how many tests we run, ' +
  'whether each alert passed the CAP 1.2 checks, the number of errors and warnings, the alert\u2019s status and message type, ' +
  'our ratings, and the pictures and comments we choose to send. The text and XML of alerts are never recorded, ' +
  'but a picture shows what was on our screen and can include alert text. Green Media Foundation may share these results, ' +
  'pictures and comments, with our organisation\u2019s name, type and country, in its reports to WMO and ITU. ' +
  'Our contact details are not shared. We can leave the programme at any time, and our records are then deleted.';

const ORG_TYPES = new Set(['met', 'civil', 'other-authority', 'iptv', 'broadcaster', 'media', 'deaf', 'other']);
const STATUSES = new Set(['Actual', 'Exercise', 'System', 'Test', 'Draft']);
const MSGTYPES = new Set(['Alert', 'Update', 'Cancel', 'Ack', 'Error']);
const RATINGS = new Set(['yes', 'partly', 'no']);
const CAP_KINDS = new Set(['works', 'problem', 'idea']);
const MAX_IMAGE = 2 * 1024 * 1024;
const LIMITS = { join: 5, result: 300, rating: 300, capture: 20 };   // per day: joins per address, the rest per participant
const VIEWERS = new Set(['WMO', 'ITU']);                              // observers who may see programme results

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const int = (v, max) => Math.max(0, Math.min(max, parseInt(v, 10) || 0));
const day = () => new Date().toISOString().slice(0, 10);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS participants (id TEXT PRIMARY KEY, org TEXT NOT NULL, org_type TEXT NOT NULL, country TEXT NOT NULL,
     contact_name TEXT, email TEXT NOT NULL, consent_at TEXT NOT NULL, consent_version TEXT NOT NULL, created_at TEXT NOT NULL,
     verified INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS p_results (id INTEGER PRIMARY KEY, pid TEXT NOT NULL, ts TEXT NOT NULL, kind TEXT NOT NULL,
     valid INTEGER NOT NULL, errors INTEGER NOT NULL, warnings INTEGER NOT NULL, status TEXT, msg_type TEXT)`,
  `CREATE TABLE IF NOT EXISTS p_ratings (id INTEGER PRIMARY KEY, pid TEXT NOT NULL, ts TEXT NOT NULL, rating TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS p_captures (id TEXT PRIMARY KEY, pid TEXT NOT NULL, ts TEXT NOT NULL, kind TEXT NOT NULL,
     comment TEXT, r2_key TEXT, bytes INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS p_limits (k TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS p_results_pid ON p_results (pid)`,
  `CREATE INDEX IF NOT EXISTS p_ratings_pid ON p_ratings (pid)`,
  `CREATE INDEX IF NOT EXISTS p_captures_pid ON p_captures (pid)`,
];
let ready = false;
async function ensure(db) {
  if (ready) return;
  await db.batch(SCHEMA.map(s => db.prepare(s)));
  ready = true;
}
async function hash(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}
// Counts one use of a daily allowance; false when it is used up.
async function allow(db, key, max) {
  const k = `${day()}|${key}`;
  const row = await db.prepare('INSERT INTO p_limits (k, n) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(k).first();
  return (row?.n || 1) <= max;
}
async function participant(db, id) {
  if (!/^[a-f0-9]{32}$/.test(String(id || ''))) return null;
  return db.prepare('SELECT * FROM participants WHERE id = ?').bind(id).first();
}
async function body(request) {
  try { return await request.json(); } catch { return {}; }
}

// ── Open routes on test.cap24.org ───────────────────────────────────────
export async function programmeApi(request, env) {
  const db = env.TESTDB;
  if (!db) return json({ error: 'not-configured' }, 503);
  await ensure(db);
  const url = new URL(request.url), path = url.pathname.replace(/^\/api/, ''), now = new Date().toISOString();
  const m = request.method;

  if (path === '/stats' && m === 'GET') {
    const r = await db.prepare(`SELECT
        (SELECT COUNT(*) FROM p_results) AS tests,
        (SELECT COUNT(*) FROM participants) AS organisations,
        (SELECT COUNT(DISTINCT country) FROM participants) AS countries`).first();
    return json({ tests: r.tests, organisations: r.organisations, countries: r.countries, note: 'Organisations that joined the test programme only.' });
  }
  if (path === '/consent-text' && m === 'GET') return json({ version: CONSENT_VERSION, text: CONSENT_TEXT });
  if (m !== 'POST') return json({ error: 'not-found' }, 404);

  if (path === '/join') {
    const b = await body(request);
    const org = str(b.org, 120), type = str(b.orgType, 20), country = str(b.country, 60), email = str(b.email, 160).toLowerCase();
    if (!org || !country || !ORG_TYPES.has(type) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'missing-fields' }, 400);
    if (b.consent !== true || b.consentVersion !== CONSENT_VERSION) return json({ error: 'consent-required' }, 400);
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    if (!(await allow(db, 'join:' + await hash(ip + day() + (env.ACCESS_AUD || '')), LIMITS.join))) return json({ error: 'too-many' }, 429);
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
    await db.prepare(`INSERT INTO participants (id, org, org_type, country, contact_name, email, consent_at, consent_version, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, org, type, country, str(b.name, 120) || null, email, now, CONSENT_VERSION, now).run();
    return json({ id, org, country });
  }

  const b = path === '/capture' ? null : await body(request);
  if (path === '/capture') {
    let form; try { form = await request.formData(); } catch { return json({ error: 'bad-form' }, 400); }
    const p = await participant(db, form.get('id'));
    if (!p) return json({ error: 'not-joined' }, 403);
    if (!(await allow(db, 'capture:' + p.id, LIMITS.capture))) return json({ error: 'too-many' }, 429);
    const kind = CAP_KINDS.has(form.get('kind')) ? form.get('kind') : 'idea';
    const comment = str(form.get('comment'), 2000) || null;
    const file = form.get('image');
    const cid = crypto.randomUUID();
    let key = null, bytes = 0;
    if (file && typeof file === 'object' && file.size) {
      if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > MAX_IMAGE) return json({ error: 'image-too-big-or-wrong-type' }, 400);
      if (!env.CAPTURES) return json({ error: 'pictures-not-configured' }, 503);
      key = `${p.id}/${cid}.${file.type === 'image/png' ? 'png' : 'jpg'}`; bytes = file.size;
      await env.CAPTURES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    }
    if (!key && !comment) return json({ error: 'empty' }, 400);
    await db.prepare('INSERT INTO p_captures (id, pid, ts, kind, comment, r2_key, bytes) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(cid, p.id, now, kind, comment, key, bytes).run();
    return json({ ok: true });
  }

  const p = await participant(db, b.id);
  if (!p) return json({ error: 'not-joined' }, 403);
  if (path === '/result') {
    if (!(await allow(db, 'result:' + p.id, LIMITS.result))) return json({ error: 'too-many' }, 429);
    await db.prepare('INSERT INTO p_results (pid, ts, kind, valid, errors, warnings, status, msg_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(p.id, now, b.kind === 'load' ? 'load' : 'validate', b.valid ? 1 : 0, int(b.errors, 999), int(b.warnings, 999),
        STATUSES.has(b.status) ? b.status : null, MSGTYPES.has(b.msgType) ? b.msgType : null).run();
    return json({ ok: true });
  }
  if (path === '/rating') {
    if (!RATINGS.has(b.rating)) return json({ error: 'bad-rating' }, 400);
    if (!(await allow(db, 'rating:' + p.id, LIMITS.rating))) return json({ error: 'too-many' }, 429);
    await db.prepare('INSERT INTO p_ratings (pid, ts, rating) VALUES (?, ?, ?)').bind(p.id, now, b.rating).run();
    return json({ ok: true });
  }
  if (path === '/leave') { await removeParticipant(env, p.id); return json({ ok: true, removed: true }); }
  return json({ error: 'not-found' }, 404);
}

export async function removeParticipant(env, pid) {
  const db = env.TESTDB;
  const caps = await db.prepare('SELECT r2_key FROM p_captures WHERE pid = ? AND r2_key IS NOT NULL').bind(pid).all();
  if (env.CAPTURES && caps.results.length) await env.CAPTURES.delete(caps.results.map(r => r.r2_key));
  await db.batch(['p_results', 'p_ratings', 'p_captures'].map(t => db.prepare(`DELETE FROM ${t} WHERE pid = ?`).bind(pid))
    .concat(db.prepare('DELETE FROM participants WHERE id = ?').bind(pid)));
}

// ── Signed-in report (cap24.org/test/api/programme…), called from test-api.js ──
// me = { role: 'gmf' | 'observer' | ..., org }
export async function programmeAdmin(path, request, env, me) {
  const db = env.TESTDB; await ensure(db);
  const full = me.role === 'gmf';
  if (!full && !(me.role === 'observer' && VIEWERS.has(me.org))) return json({ error: 'not-allowed' }, 403);
  const url = new URL(request.url);

  if (path.startsWith('/programme/capture/') && request.method === 'GET') {
    const id = path.split('/').pop();
    const c = await db.prepare('SELECT r2_key FROM p_captures WHERE id = ?').bind(id).first();
    if (!c?.r2_key || !env.CAPTURES) return json({ error: 'not-found' }, 404);
    const o = await env.CAPTURES.get(c.r2_key);
    if (!o) return json({ error: 'not-found' }, 404);
    return new Response(o.body, { headers: { 'content-type': o.httpMetadata?.contentType || 'image/png', 'cache-control': 'private, no-store' } });
  }
  if (path === '/programme' || path === '/programme.csv') {
    const rows = (await db.prepare(`SELECT p.id, p.org, p.org_type, p.country, p.verified, p.created_at,
        ${full ? 'p.contact_name, p.email,' : ''}
        (SELECT COUNT(*) FROM p_results r WHERE r.pid = p.id) AS tests,
        (SELECT COUNT(*) FROM p_results r WHERE r.pid = p.id AND r.valid = 1) AS passed,
        (SELECT COALESCE(SUM(errors),0) FROM p_results r WHERE r.pid = p.id) AS errors,
        (SELECT COALESCE(SUM(warnings),0) FROM p_results r WHERE r.pid = p.id) AS warnings,
        (SELECT COUNT(*) FROM p_ratings g WHERE g.pid = p.id AND g.rating = 'yes') AS looked_right,
        (SELECT COUNT(*) FROM p_ratings g WHERE g.pid = p.id AND g.rating = 'partly') AS partly,
        (SELECT COUNT(*) FROM p_ratings g WHERE g.pid = p.id AND g.rating = 'no') AS looked_wrong,
        (SELECT COUNT(*) FROM p_captures c WHERE c.pid = p.id) AS sent,
        (SELECT MAX(ts) FROM p_results r WHERE r.pid = p.id) AS last_test
      FROM participants p ORDER BY p.created_at`).all()).results;
    if (path === '/programme.csv') {
      const cols = Object.keys(rows[0] || { org: '' }).filter(c => c !== 'id');
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\r\n');
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="cap24-test-programme-${day()}.csv"`, 'cache-control': 'no-store' } });
    }
    const sent = (await db.prepare(`SELECT c.id, c.ts, c.kind, c.comment, c.r2_key IS NOT NULL AS has_image, p.org, p.country
      FROM p_captures c JOIN participants p ON p.id = c.pid ORDER BY c.ts DESC LIMIT 200`).all()).results;
    return json({ scope: full ? 'full' : 'organisation', consentVersion: CONSENT_VERSION, participants: rows, sent });
  }
  if (full && path === '/programme/verify' && request.method === 'POST') {
    const b = await body(request);
    await db.prepare('UPDATE participants SET verified = ? WHERE id = ?').bind(b.verified ? 1 : 0, String(b.id || '')).run();
    return json({ ok: true });
  }
  if (full && path === '/programme/participant' && request.method === 'DELETE') {
    await removeParticipant(env, String(url.searchParams.get('id') || ''));
    return json({ ok: true });
  }
  return json({ error: 'not-found' }, 404);
}
