import { neon } from '@neondatabase/serverless';
import { hasAdminSession } from '../lib/admin-session.js';

const TYPES = new Set(['masuk', 'keluar', 'barang']);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' },
  });
}

function isSameOrigin(request) {
  return request.headers.get('origin') === new URL(request.url).origin;
}

async function database() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_NOT_CONFIGURED');
  const sql = neon(process.env.DATABASE_URL);
  await sql`CREATE TABLE IF NOT EXISTS kasmawar_settings (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    opening_balance NUMERIC(15, 2) NOT NULL DEFAULT 0
  )`;
  await sql`INSERT INTO kasmawar_settings (id, opening_balance) VALUES (TRUE, 0) ON CONFLICT (id) DO NOTHING`;
  await sql`CREATE TABLE IF NOT EXISTS kasmawar_transactions (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('masuk', 'keluar', 'barang')),
    date DATE NOT NULL,
    description VARCHAR(100) NOT NULL,
    qty NUMERIC(15, 3) NOT NULL CHECK (qty > 0),
    amount NUMERIC(15, 2) NOT NULL CHECK (amount > 0),
    total NUMERIC(18, 2) NOT NULL CHECK (total > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE kasmawar_transactions ADD COLUMN IF NOT EXISTS proof TEXT`;
  return sql;
}

function validTransaction(item) {
  return item && typeof item.id === 'string' && item.id.length <= 100 && TYPES.has(item.type)
    && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && typeof item.description === 'string'
    && item.description.trim().length > 0 && item.description.length <= 100
    && Number.isFinite(Number(item.qty)) && Number(item.qty) > 0
    && Number.isFinite(Number(item.amount)) && Number(item.amount) > 0;
}

function validProof(item) {
  return !item.proof || (['masuk', 'keluar'].includes(item.type)
    && typeof item.proof === 'string' && item.proof.length <= 1100000
    && /^data:image\/(jpeg|png|webp);base64,/.test(item.proof));
}

async function getState(sql, includeProof = false) {
  const [settings] = await sql`SELECT opening_balance FROM kasmawar_settings WHERE id = TRUE`;
  const rows = await sql`SELECT id, type, date::text AS date, description, qty, amount, total, proof
    FROM kasmawar_transactions ORDER BY date DESC, created_at DESC`;
  return {
    openingBalance: Number(settings?.opening_balance || 0),
    transactions: rows.map(row => ({
      ...row,
      hasProof: Boolean(row.proof),
      proof: includeProof ? row.proof : null,
      qty: Number(row.qty),
      amount: Number(row.amount),
      total: Number(row.total),
    })),
  };
}

async function handler(request) {
  let sql;
  try {
    if (request.method !== 'GET' && request.method !== 'POST') {
      return json({ error: 'Metode tidak didukung.' }, 405, { Allow: 'GET, POST' });
    }
    if (request.method === 'POST') {
      if (!isSameOrigin(request)) return json({ error: 'Permintaan tidak valid.' }, 403);
      if (!hasAdminSession(request)) return json({ error: 'Sesi admin tidak berlaku.' }, 401);
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return json({ error: 'Format permintaan tidak valid.' }, 415);
      }
      const contentLength = Number(request.headers.get('content-length') || 0);
      if (contentLength > 4 * 1024 * 1024) return json({ error: 'Permintaan terlalu besar.' }, 413);
    }
    sql = await database();
    if (request.method === 'GET') return json(await getState(sql, hasAdminSession(request)));

    let body;
    try {
      const rawBody = await request.text();
      if (Buffer.byteLength(rawBody, 'utf8') > 4 * 1024 * 1024) return json({ error: 'Permintaan terlalu besar.' }, 413);
      body = JSON.parse(rawBody);
    } catch {
      return json({ error: 'Permintaan tidak valid.' }, 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'Permintaan tidak valid.' }, 400);
    }

    if (body.action === 'opening-balance') {
      const value = Number(body.value);
      if (!Number.isFinite(value) || value < 0 || value > 999999999999999) {
        return json({ error: 'Saldo awal tidak valid.' }, 400);
      }
      await sql`UPDATE kasmawar_settings SET opening_balance = ${value} WHERE id = TRUE`;
      return json(await getState(sql));
    }

    if (body.action === 'add-transaction') {
      const item = body.transaction;
      if (!validTransaction(item)) return json({ error: 'Data transaksi tidak valid.' }, 400);
      if (!validProof(item)) return json({ error: 'Bukti pembayaran tidak valid.' }, 400);
      const qty = Number(item.qty);
      const amount = Number(item.amount);
      const total = qty * amount;
      if (!Number.isFinite(total) || total <= 0 || total > 999999999999999999) {
        return json({ error: 'Total transaksi tidak valid.' }, 400);
      }
      await sql`INSERT INTO kasmawar_transactions (id, type, date, description, qty, amount, total, proof)
        VALUES (${item.id}, ${item.type}, ${item.date}, ${item.description.trim()}, ${qty}, ${amount}, ${total}, ${item.proof || null})`;
      return json(await getState(sql));
    }

    if (body.action === 'update-transaction') {
      const item = body.transaction;
      if (!validTransaction(item)) return json({ error: 'Data transaksi tidak valid.' }, 400);
      if (!validProof(item)) return json({ error: 'Bukti pembayaran tidak valid.' }, 400);
      const qty = Number(item.qty);
      const amount = Number(item.amount);
      const total = qty * amount;
      if (!Number.isFinite(total) || total <= 0 || total > 999999999999999999) {
        return json({ error: 'Total transaksi tidak valid.' }, 400);
      }
      const updated = await sql`UPDATE kasmawar_transactions
        SET type = ${item.type}, date = ${item.date}, description = ${item.description.trim()},
            qty = ${qty}, amount = ${amount}, total = ${total}, proof = ${item.proof || null}
        WHERE id = ${item.id}
        RETURNING id`;
      if (!updated.length) return json({ error: 'Transaksi tidak ditemukan.' }, 404);
      return json(await getState(sql));
    }

    if (body.action === 'delete-transaction') {
      if (typeof body.id !== 'string' || body.id.length > 100) return json({ error: 'ID transaksi tidak valid.' }, 400);
      await sql`DELETE FROM kasmawar_transactions WHERE id = ${body.id}`;
      return json(await getState(sql));
    }

    if (body.action === 'import-local-data') {
      const value = Number(body.openingBalance);
      const items = body.transactions;
      if (!Number.isFinite(value) || value < 0 || !Array.isArray(items) || items.length > 10000 || !items.every(validTransaction)) {
        return json({ error: 'Data lama tidak valid.' }, 400);
      }
      const existing = await sql`SELECT COUNT(*)::int AS count FROM kasmawar_transactions`;
      const [settings] = await sql`SELECT opening_balance FROM kasmawar_settings WHERE id = TRUE`;
      if (Number(existing[0]?.count) !== 0 || Number(settings?.opening_balance) !== 0) {
        return json({ error: 'Database sudah berisi data; migrasi lokal dibatalkan.' }, 409);
      }
      await sql`UPDATE kasmawar_settings SET opening_balance = ${value} WHERE id = TRUE`;
      if (items.length) {
        const imported = items.map(item => ({
          id: item.id,
          type: item.type,
          date: item.date,
          description: item.description.trim(),
          qty: Number(item.qty),
          amount: Number(item.amount),
          total: Number(item.qty) * Number(item.amount),
        }));
        await sql`INSERT INTO kasmawar_transactions (id, type, date, description, qty, amount, total)
          SELECT id, type, date, description, qty, amount, total
          FROM jsonb_to_recordset(${JSON.stringify(imported)}::jsonb) AS item(
            id text, type text, date date, description text, qty numeric, amount numeric, total numeric
          ) ON CONFLICT (id) DO NOTHING`;
      }
      return json(await getState(sql));
    }

    return json({ error: 'Aksi tidak dikenal.' }, 400);
  } catch (error) {
    console.error('KasMawar ledger error:', error);
    if (error.message === 'DATABASE_NOT_CONFIGURED') return json({ error: 'Database belum tersambung.' }, 503);
    return json({ error: 'Data kas belum dapat diproses.' }, 500);
  }
}

export default { fetch: handler };
