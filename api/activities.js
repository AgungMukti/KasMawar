import { neon } from '@neondatabase/serverless';
import { hasAdminSession } from '../lib/admin-session.js';

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      ...extraHeaders,
    },
  });
}

function isSameOrigin(request) {
  return request.headers.get('origin') === new URL(request.url).origin;
}

async function database() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_NOT_CONFIGURED');
  const sql = neon(process.env.DATABASE_URL);
  await sql`CREATE TABLE IF NOT EXISTS kasmawar_activities (
    id TEXT PRIMARY KEY,
    title VARCHAR(120) NOT NULL,
    date DATE NOT NULL,
    description VARCHAR(2000) NOT NULL DEFAULT '',
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  return sql;
}

function validActivity(item) {
  return item && typeof item.id === 'string' && item.id.length <= 100
    && typeof item.title === 'string' && item.title.trim().length > 0 && item.title.length <= 120
    && typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
    && typeof item.description === 'string' && item.description.length <= 2000
    && Array.isArray(item.attachments) && item.attachments.length > 0 && item.attachments.length <= 6
    && item.attachments.every(image => typeof image === 'string' && image.length <= 800000
      && /^data:image\/(jpeg|png|webp);base64,/.test(image));
}

async function handler(request) {
  try {
    if (!['GET', 'POST', 'DELETE'].includes(request.method)) {
      return json({ error: 'Metode tidak didukung.' }, 405, { Allow: 'GET, POST, DELETE' });
    }
    if (request.method !== 'GET') {
      if (!isSameOrigin(request)) return json({ error: 'Permintaan tidak valid.' }, 403);
      if (!hasAdminSession(request)) return json({ error: 'Sesi admin tidak berlaku.' }, 401);
    }
    const sql = await database();
    if (request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('id');
      if (id) {
        const [activity] = await sql`SELECT id, title, date::text AS date, description, attachments
          FROM kasmawar_activities WHERE id = ${id}`;
        if (!activity) return json({ error: 'Laporan kegiatan tidak ditemukan.' }, 404);
        return json({ activity });
      }
      const activities = await sql`SELECT id, title, date::text AS date, description,
          attachments -> 0 AS thumbnail, jsonb_array_length(attachments)::int AS "attachmentCount"
        FROM kasmawar_activities ORDER BY date DESC, created_at DESC`;
      return json({ activities });
    }

    if (request.method === 'DELETE') {
      const id = new URL(request.url).searchParams.get('id');
      if (!id || id.length > 100) return json({ error: 'ID laporan kegiatan tidak valid.' }, 400);
      await sql`DELETE FROM kasmawar_activities WHERE id = ${id}`;
      return json({ ok: true });
    }

    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      return json({ error: 'Format permintaan tidak valid.' }, 415);
    }
    const body = await request.json();
    const item = body?.activity;
    if (!validActivity(item)) return json({ error: 'Data laporan atau lampiran tidak valid.' }, 400);
    const bodySize = Buffer.byteLength(JSON.stringify(item), 'utf8');
    if (bodySize > 4 * 1024 * 1024) return json({ error: 'Ukuran seluruh lampiran maksimal 4 MB.' }, 413);
    await sql`INSERT INTO kasmawar_activities (id, title, date, description, attachments)
      VALUES (${item.id}, ${item.title.trim()}, ${item.date}, ${item.description.trim()}, ${JSON.stringify(item.attachments)}::jsonb)`;
    return json({ ok: true });
  } catch (error) {
    console.error('KasMawar activities error:', error);
    if (error.message === 'DATABASE_NOT_CONFIGURED') return json({ error: 'Database belum tersambung.' }, 503);
    return json({ error: 'Laporan kegiatan belum dapat diproses.' }, 500);
  }
}

export default { fetch: handler };
