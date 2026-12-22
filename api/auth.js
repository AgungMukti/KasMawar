import { timingSafeEqual } from 'node:crypto';
import { createSessionToken, hasAdminSession, sessionCookie } from '../lib/admin-session.js';

const SESSION_SECONDS = 60 * 60 * 8;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', ...headers },
  });
}

function isSameOrigin(request) {
  return request.headers.get('origin') === new URL(request.url).origin;
}

async function handler(request) {
  if (request.method === 'GET') {
    return json({ authenticated: hasAdminSession(request) });
  }

  if (request.method === 'DELETE') {
    if (!isSameOrigin(request)) return json({ error: 'Permintaan tidak valid.' }, 403);
    return json({ authenticated: false }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }

  if (request.method !== 'POST') {
    return json({ error: 'Metode tidak didukung.' }, 405, { Allow: 'GET, POST, DELETE' });
  }

  if (!isSameOrigin(request)) {
    return json({ error: 'Permintaan tidak valid.' }, 403);
  }

  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!username || !password || !secret || secret.length < 32) {
    return json({ error: 'Login belum dikonfigurasi.' }, 503);
  }

  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return json({ error: 'Format permintaan tidak valid.' }, 415);
  }
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 8192) return json({ error: 'Permintaan terlalu besar.' }, 413);

  let submitted;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 8192) return json({ error: 'Permintaan terlalu besar.' }, 413);
    submitted = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Permintaan tidak valid.' }, 400);
  }

  const submittedUser = Buffer.from(String(submitted?.username || ''));
  const submittedPassword = Buffer.from(String(submitted?.password || ''));
  const expectedUser = Buffer.from(username);
  const expectedPassword = Buffer.from(password);
  const userMatches = submittedUser.length === expectedUser.length && timingSafeEqual(submittedUser, expectedUser);
  const passwordMatches = submittedPassword.length === expectedPassword.length && timingSafeEqual(submittedPassword, expectedPassword);

  if (!userMatches || !passwordMatches) return json({ error: 'Nama pengguna atau kata sandi salah.' }, 401);

  const token = createSessionToken(username, secret, Date.now() + SESSION_SECONDS * 1000);
  return json({ authenticated: true }, 200, { 'Set-Cookie': sessionCookie(token, SESSION_SECONDS) });
}

export default { fetch: handler };
