// CAP24 Media Dashboard · test build API (/test/api/*)
// Mounted from worker.js. Cloudflare Access protects /test/*; this module still verifies the
// Access token on every request, so a request that skipped Access is refused.
//
// Records: who signed in, consent time, clicks and changes (card + control label), time per card,
// check results (counts only) and comments. NEVER alert text or XML: the browser never sends it.
//
// Bindings and settings (wrangler.jsonc):
//   TESTDB             D1 database (schema.sql)
//   ACCESS_TEAM_DOMAIN e.g. "gmf.cloudflareaccess.com"   (Zero Trust team domain)
//   ACCESS_AUD         Application Audience (AUD) tag of the Access application for /test/*
//   ADMIN_EMAILS       comma-separated team addresses or "@domain" entries (full detail, tester admin)
//   OBSERVER_DOMAINS   comma-separated domains with insight access, default "wmo.int,itu.int,fema.dhs.gov"
//   SEAT_LIMIT         default 50 (Cloudflare free plan); shown in the GMF view only

import { programmeAdmin } from './programme-api.js';

const KINDS = new Set(['click', 'change', 'check', 'consent', 'comment-open']);
const FB_KINDS = new Set(['works', 'problem', 'idea']);
const ORG_BY_DOMAIN = { 'wmo.int': 'WMO', 'itu.int': 'ITU', 'fema.dhs.gov': 'FEMA' };
const KEEP_DAYS = 90;

const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const list = s => String(s || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);

// ── Access token (RS256 JWT) ───────────────────────────────────────────
let certCache = { at: 0, keys: [] };
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function accessEmail(request, env) {
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const [h, p, sig] = token.split('.');
  if (!h || !p || !sig) return null;
  const head = JSON.parse(new TextDecoder().decode(b64u(h)));
  const claims = JSON.parse(new TextDecoder().decode(b64u(p)));
  if (Date.now() - certCache.at > 3600e3) {
    const r = await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
    if (!r.ok) return null;
    certCache = { at: Date.now(), keys: (await r.json()).keys || [] };
  }
  const jwk = certCache.keys.find(k => k.kid === head.kid);
  if (!jwk || head.alg !== 'RS256') return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(sig), new TextEncoder().encode(`${h}.${p}`));
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ok || !aud.includes(env.ACCESS_AUD) || claims.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`
      || !claims.exp || claims.exp * 1000 < Date.now()) return null;
  return claims.email ? String(claims.email).toLowerCase() : null;
}

// ── Who is this? ───────────────────────────────────────────────────────
async function whoIs(db, env, email) {
  const domain = email.split('@')[1] || '';
  const row = await db.prepare('SELECT * FROM testers WHERE email = ?').bind(email).first();
  const admins = list(env.ADMIN_EMAILS);   // full addresses, or "@domain" for a whole domain
  if (admins.includes(email) || admins.includes('@' + domain)) return { email, role: 'gmf', org: row?.org || 'Green Media Foundation', row };
  if (list(env.OBSERVER_DOMAINS || 'wmo.int,itu.int,fema.dhs.gov').includes(domain)) {
    const org = ORG_BY_DOMAIN[domain] || domain;
    if (!row) await db.prepare('INSERT INTO testers (email, org, role, added_at) VALUES (?, ?, ?, ?)')
      .bind(email, org, 'observer', new Date().toISOString()).run();
    const fresh = row || await db.prepare('SELECT * FROM testers WHERE email = ?').bind(email).first();
    if (fresh?.ended_at) return { email, role: 'none', org };
    return { email, role: 'observer', org, row: fresh };
  }
  const today = new Date().toISOString().slice(0, 10);
  if (row && !row.ended_at && (!row.end_at || row.end_at >= today)) return { email, role: row.role, org: row.org, row };
  return { email, role: 'none', org: row?.org || null };
}

// ── Roll person-level rows into organisation totals, then delete them ──
async function rollUp(db, where, args) {
  await db.batch([
    db.prepare(`INSERT INTO totals (month, org, card, label, kind, count, seconds)
      SELECT substr(ts,1,7), org, coalesce(card,''), coalesce(label,''), kind, count(*), 0 FROM events WHERE ${where}
      GROUP BY 1,2,3,4,5 ON CONFLICT(month, org, card, label, kind) DO UPDATE SET count = count + excluded.count`).bind(...args),
    db.prepare(`INSERT INTO totals (month, org, card, label, kind, count, seconds)
      SELECT substr(day,1,7), org, coalesce(card,''), '', 'dwell', 0, sum(seconds) FROM dwell WHERE ${where.replace(/\bts\b/g, 'day')}
      GROUP BY 1,2,3 ON CONFLICT(month, org, card, label, kind) DO UPDATE SET seconds = seconds + excluded.seconds`).bind(...args),
    db.prepare(`DELETE FROM events WHERE ${where}`).bind(...args),
    db.prepare(`DELETE FROM dwell WHERE ${where.replace(/\bts\b/g, 'day')}`).bind(...args),
  ]);
}

// ── Routes ─────────────────────────────────────────────────────────────
export async function handle(request, env, email) {
  const db = env.TESTDB, url = new URL(request.url), path = url.pathname.replace(/^\/test\/api/, '');
  const me = await whoIs(db, env, email);
  const now = new Date().toISOString();

  if (path === '/me' && request.method === 'GET')
    return json({ email, role: me.role, org: me.org, consented: !!me.row?.consent_at, end_at: me.row?.end_at || null });
  if (me.role === 'none') return json({ error: 'not-registered' }, 403);

  if (path === '/consent' && request.method === 'POST') {
    await db.prepare('INSERT INTO testers (email, org, role, added_at, consent_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET consent_at = excluded.consent_at')
      .bind(email, me.org, me.role, now, now).run();
    return json({ ok: true });
  }
  // Test programme report (organisations that joined on test.cap24.org): GMF in full, WMO and ITU by organisation.
  if (path.startsWith('/programme')) return programmeAdmin(path, request, env, me);
  // The usage notice gates recording only; review and tester admin work without it.
  if (!me.row?.consent_at && path !== '/insight' && !path.startsWith('/admin/')) return json({ error: 'consent-required' }, 403);

  if (path === '/events' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const evs = (Array.isArray(body.events) ? body.events : []).slice(0, 500).filter(e => KINDS.has(e.kind));
    const dw = (Array.isArray(body.dwell) ? body.dwell : []).slice(0, 200)
      .filter(d => Number.isFinite(d.seconds) && d.seconds > 0 && d.seconds <= 3600);
    const stmts = [
      ...evs.map(e => db.prepare('INSERT INTO events (email, org, ts, kind, view, card, label, value) VALUES (?,?,?,?,?,?,?,?)')
        .bind(email, me.org, now, e.kind, cut(e.view, 20), cut(e.card, 60), cut(e.label, 80),
              e.kind === 'check' || e.kind === 'change' ? cut(e.value, 40) : null)),
      ...dw.map(d => db.prepare('INSERT INTO dwell (email, org, day, view, card, seconds) VALUES (?,?,?,?,?,?)')
        .bind(email, me.org, now.slice(0, 10), cut(d.view, 20), cut(d.card, 60), Math.round(d.seconds))),
    ];
    if (stmts.length) await db.batch(stmts);
    return json({ ok: true, events: evs.length, dwell: dw.length });
  }

  if (path === '/feedback' && request.method === 'POST') {
    const b = await request.json().catch(() => ({}));
    const text = cut((b.text || '').trim(), 2000);
    if (!text) return json({ error: 'empty' }, 400);
    await db.prepare('INSERT INTO feedback (email, org, ts, card, kind, text) VALUES (?,?,?,?,?,?)')
      .bind(email, me.org, now, cut(b.card, 60), FB_KINDS.has(b.kind) ? b.kind : 'idea', text).run();
    return json({ ok: true });
  }

  if (path === '/insight' && request.method === 'GET') {
    if (me.role !== 'gmf' && me.role !== 'observer') return json({ error: 'forbidden' }, 403);
    const person = me.role === 'gmf';
    const useLive = (await db.prepare(`SELECT coalesce(card,'') AS card, coalesce(label,'') AS label, count(*) AS n FROM events
      WHERE kind IN ('click','change') GROUP BY 1,2`).all()).results;
    const useOld = (await db.prepare(`SELECT card, label, sum(count) AS n FROM totals WHERE kind IN ('click','change') GROUP BY 1,2`).all()).results;
    const use = new Map();
    [...useLive, ...useOld].forEach(r => { const k = `${r.card} · ${r.label}`; use.set(k, (use.get(k) || 0) + r.n); });
    const secs = (await db.prepare(`SELECT (SELECT coalesce(sum(seconds),0) FROM dwell) + (SELECT coalesce(sum(seconds),0) FROM totals) AS s`).first()).s;
    const testers = (await db.prepare(`SELECT count(*) AS n, count(DISTINCT org) AS o FROM testers WHERE consent_at IS NOT NULL`).first());
    const fb = (await db.prepare('SELECT email, org, ts, card, kind, text FROM feedback ORDER BY ts DESC LIMIT 300').all()).results;
    const out = {
      scope: person ? 'person' : 'organisation',
      stats: { testers: testers.n, organisations: testers.o, seconds: secs, comments: fb.length },
      use: [...use].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
      feedback: fb.map(f => ({ who: person ? f.email : null, org: f.org, ts: f.ts, card: f.card, kind: f.kind, text: f.text })),
    };
    if (person) {
      out.testers = (await db.prepare('SELECT email, org, role, added_at, end_at, consent_at, ended_at FROM testers ORDER BY ended_at IS NOT NULL, org, email').all()).results;
      out.seats = { used: out.testers.filter(t => !t.ended_at && t.consent_at).length, limit: Number(env.SEAT_LIMIT || 50) };
    }
    return json(out);
  }

  if (path === '/admin/testers') {
    if (me.role !== 'gmf') return json({ error: 'forbidden' }, 403);
    if (request.method === 'POST') {
      const b = await request.json().catch(() => ({}));
      const em = String(b.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em) || !b.org) return json({ error: 'email and organisation required' }, 400);
      const role = ['tester', 'observer', 'gmf'].includes(b.role) ? b.role : 'tester';
      await db.prepare(`INSERT INTO testers (email, org, role, added_at, end_at) VALUES (?,?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET org = excluded.org, role = excluded.role, end_at = excluded.end_at, ended_at = NULL`)
        .bind(em, cut(b.org, 120), role, now, /^\d{4}-\d{2}-\d{2}$/.test(b.end_at || '') ? b.end_at : null).run();
      return json({ ok: true, reminder: 'Also add this address to the Cloudflare Access policy for its group.' });
    }
    if (request.method === 'DELETE') {
      const em = String(url.searchParams.get('email') || '').toLowerCase();
      if (!em) return json({ error: 'email required' }, 400);
      await rollUp(db, 'email = ?', [em]);
      await db.batch([
        db.prepare('UPDATE feedback SET email = NULL WHERE email = ?').bind(em),
        db.prepare('UPDATE testers SET ended_at = ? WHERE email = ?').bind(now, em),
      ]);
      return json({ ok: true, reminder: 'Now remove this user\u2019s seat in Cloudflare Zero Trust, Users.' });
    }
  }
  return json({ error: 'not-found' }, 404);
}

export async function testApi(request, env) {
  if (!env.TESTDB) return json({ error: 'not-configured' }, 503);
  const email = await accessEmail(request, env).catch(() => null);
  if (!email) return json({ error: 'sign-in-required' }, 401);
  return handle(request, env, email);
}

// Daily: person-level rows older than KEEP_DAYS become organisation totals.
export async function retention(env) {
  if (!env.TESTDB) return;
  const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  await rollUp(env.TESTDB, 'ts < ?', [cutoff]);
}
