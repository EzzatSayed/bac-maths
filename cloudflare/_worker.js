/* _worker.js — Pages advanced mode: /api/* goes to student accounts + admin; everything else is static assets.
   Rebuilt 2027-01-01 for the fix build. Same routes and same JSON shapes as the live API:
   POST /api/signup, POST /api/login, GET|POST /api/progress, GET /api/admin?key=,
   POST /api/admin/init {key} (one time, only when no key is stored), POST /api/admin/key {key,next}. */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8'
};
const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: CORS });
const normPhone = (p) => String(p || '').replace(/[^\d+]/g, '').slice(0, 20);
const newToken = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
};
const sha256hex = async (s) => {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
};
async function keyOk(env, key) {
  if (!key) return false;
  const row = await env.DB.prepare('SELECT v FROM settings WHERE k = ?').bind('admin_key_hash').first();
  if (!row || !row.v) return false;
  return (await sha256hex(String(key).trim())) === String(row.v);
}
const PROG_COLS = 'chapter, branch, opened, done, ok, tries, last_at';
let QUIZ_TABLE = null;

async function api(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (!env || !env.DB) return json({ error: 'no_database' }, 500);

  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  let body = {};
  if (request.method === 'POST') {
    try { body = await request.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }
  }

  try {
    // إنشاء حساب: اسم + رقم هاتف
    if (route === 'signup' && request.method === 'POST') {
      const name = String(body.name || '').trim().slice(0, 40);
      const phone = normPhone(body.phone);
      if (name.length < 2) return json({ error: 'name' }, 400);
      if (phone.replace(/\D/g, '').length < 7) return json({ error: 'phone' }, 400);
      const exists = await env.DB.prepare('SELECT id, name FROM students WHERE phone = ?').bind(phone).first();
      if (exists) return json({ error: 'phone_taken', name: exists.name }, 409);
      const id = newToken();
      await env.DB.prepare('INSERT INTO students (id, name, phone, created_at) VALUES (?, ?, ?, ?)')
        .bind(id, name, phone, new Date().toISOString()).run();
      return json({ token: id, name, phone, progress: [] });
    }

    // دخول: الاسم والرقم لازم يطابقوا
    if (route === 'login' && request.method === 'POST') {
      const name = String(body.name || '').trim().slice(0, 40);
      const phone = normPhone(body.phone);
      const row = await env.DB.prepare('SELECT id, name, phone FROM students WHERE phone = ?').bind(phone).first();
      if (!row) return json({ error: 'not_found' }, 404);
      if (String(row.name).trim().toLowerCase() !== name.toLowerCase()) return json({ error: 'name_mismatch' }, 403);
      const rows = await env.DB.prepare('SELECT ' + PROG_COLS + ' FROM progress WHERE student_id = ?').bind(row.id).all();
      return json({ token: row.id, name: row.name, phone: row.phone, progress: rows.results || [] });
    }

    // قراءة التقدّم
    if (route === 'progress' && request.method === 'GET') {
      const t = url.searchParams.get('token') || '';
      const st = await env.DB.prepare('SELECT id, name FROM students WHERE id = ?').bind(t).first();
      if (!st) return json({ error: 'token' }, 401);
      const rows = await env.DB.prepare('SELECT ' + PROG_COLS + ' FROM progress WHERE student_id = ?').bind(t).all();
      return json({ name: st.name, progress: rows.results || [] });
    }

    // كتابة التقدّم: max، فما في رقم بينزل لتحت
    if (route === 'progress' && request.method === 'POST') {
      const t = String(body.token || '');
      const st = await env.DB.prepare('SELECT id FROM students WHERE id = ?').bind(t).first();
      if (!st) return json({ error: 'token' }, 401);
      const items = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
      const now = new Date().toISOString();
      const stmts = items.map(it => env.DB.prepare(
        `INSERT INTO progress (student_id, chapter, branch, opened, done, ok, tries, last_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(student_id, chapter) DO UPDATE SET
           opened = MAX(progress.opened, excluded.opened),
           done   = MAX(progress.done, excluded.done),
           ok     = MAX(progress.ok, excluded.ok),
           tries  = MAX(progress.tries, excluded.tries),
           branch = excluded.branch,
           last_at = excluded.last_at`
      ).bind(t, String(it.chapter || '').slice(0, 40), String(it.branch || '').slice(0, 4),
             it.opened ? 1 : 0, it.done ? 1 : 0, Math.max(0, it.ok | 0), Math.max(0, it.tries | 0), now));
      if (stmts.length) await env.DB.batch(stmts);
      return json({ saved: stmts.length });
    }

    // لوحة الأستاذ: أرقام الطلاب والتقدّم
    if (route === 'admin' && request.method === 'GET') {
      if (!(await keyOk(env, url.searchParams.get('key') || ''))) return json({ error: 'key' }, 401);
      const cut = new Date(Date.now() - 7 * 864e5).toISOString();
      const tot = await env.DB.prepare('SELECT COUNT(*) AS c FROM students').first();
      const act = await env.DB.prepare('SELECT COUNT(DISTINCT student_id) AS c FROM progress WHERE last_at >= ?').bind(cut).first();
      const chs = await env.DB.prepare('SELECT chapter, SUM(opened) AS opened, SUM(done) AS done, COUNT(*) AS students FROM progress GROUP BY chapter ORDER BY opened DESC').all();
      const stop = await env.DB.prepare(
        'SELECT chapter, COUNT(*) AS n FROM (' +
        ' SELECT p.student_id, p.chapter FROM progress p JOIN (SELECT student_id, MAX(last_at) AS m FROM progress GROUP BY student_id) q' +
        ' ON q.student_id = p.student_id AND q.m = p.last_at) GROUP BY chapter ORDER BY n DESC').all();
      const roster = await env.DB.prepare(
        'SELECT s.name, s.phone, s.created_at, COALESCE(SUM(p.done), 0) AS finished, COUNT(p.chapter) AS touched, MAX(p.last_at) AS last_at' +
        ' FROM students s LEFT JOIN progress p ON p.student_id = s.id GROUP BY s.id ORDER BY last_at DESC').all();
      return json({
        students: (tot && tot.c) | 0,
        active7: (act && act.c) | 0,
        chapters: chs.results || [],
        stopped: stop.results || [],
        roster: roster.results || []
      });
    }

    // أول مرّة: تثبيت مفتاح اللوحة (بس إذا ما في مفتاح محفوظ)
    if (route === 'admin/init' && request.method === 'POST') {
      const cur = await env.DB.prepare('SELECT v FROM settings WHERE k = ?').bind('admin_key_hash').first();
      if (cur && cur.v) return json({ error: 'exists' }, 409);
      const key = String(body.key || '').trim();
      if (key.length < 8) return json({ error: 'key' }, 400);
      await env.DB.prepare('INSERT INTO settings (k, v) VALUES (?, ?)').bind('admin_key_hash', await sha256hex(key)).run();
      return json({ ok: true });
    }

    // تغيير المفتاح
    if (route === 'admin/key' && request.method === 'POST') {
      if (!(await keyOk(env, body.key || ''))) return json({ error: 'key' }, 401);
      const next = String(body.next || '').trim();
      if (next.length < 8) return json({ error: 'next' }, 400);
      await env.DB.prepare('UPDATE settings SET v = ? WHERE k = ?').bind(await sha256hex(next), 'admin_key_hash').run();
      return json({ ok: true });
    }

    // نتائج الـquiz: أفضل نتيجة لكل فصل، بجدول بينخلق لحالو أول مرّة
    if (route === 'quiz') {
      if (!QUIZ_TABLE) QUIZ_TABLE = env.DB.prepare(
        'CREATE TABLE IF NOT EXISTS quiz_results (student_id TEXT NOT NULL, chapter TEXT NOT NULL,' +
        ' score INTEGER NOT NULL, total INTEGER NOT NULL, taken_at TEXT NOT NULL, PRIMARY KEY (student_id, chapter))')
        .run().catch(function (e) { QUIZ_TABLE = null; throw e; });
      try { await QUIZ_TABLE; } catch (e) { return json({ error: 'quiz_table' }, 500); }

      if (request.method === 'GET') {
        const t = url.searchParams.get('token') || '';
        const st = await env.DB.prepare('SELECT id FROM students WHERE id = ?').bind(t).first();
        if (!st) return json({ error: 'token' }, 401);
        const rows = await env.DB.prepare('SELECT chapter, score, total, taken_at FROM quiz_results WHERE student_id = ?').bind(t).all();
        return json({ quiz: rows.results || [] });
      }
      if (request.method === 'POST') {
        const t = String(body.token || '');
        const st = await env.DB.prepare('SELECT id FROM students WHERE id = ?').bind(t).first();
        if (!st) return json({ error: 'token' }, 401);
        const chapter = String(body.chapter || '').slice(0, 40);
        if (!chapter) return json({ error: 'chapter' }, 400);
        const score = Math.max(0, Math.min(60, body.score | 0));
        const total = Math.max(1, Math.min(60, body.total | 0));
        await env.DB.prepare(
          'INSERT INTO quiz_results (student_id, chapter, score, total, taken_at) VALUES (?, ?, ?, ?, ?)' +
          ' ON CONFLICT(student_id, chapter) DO UPDATE SET' +
          ' score = MAX(quiz_results.score, excluded.score), total = excluded.total, taken_at = excluded.taken_at'
        ).bind(t, chapter, score, total, new Date().toISOString()).run();
        return json({ saved: true });
      }
      return json({ error: 'method' }, 405);
    }

    return json({ error: 'route' }, 404);
  } catch (e) {
    return json({ error: 'server', detail: String((e && e.message) || e).slice(0, 120) }, 500);
  }
}

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    if (u.pathname === '/api' || u.pathname.startsWith('/api/')) return api(request, env);
    return env.ASSETS.fetch(request);
  }
};
