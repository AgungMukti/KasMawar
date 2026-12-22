import { timingSafeEqual } from 'node:crypto';
import { createSessionToken, hasAdminSession, sessionCookie } from '../lib/admin-session.js';

const SESSION_SECONDS = 60 * 60 * 8;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

async function handler(request) {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!username || !password || !secret || secret.length < 32) {
    return json({ error: 'Login belum dikonfigurasi.' }, 503);
  }

  if (request.method === 'GET') {
    return json({ authenticated: hasAdminSession(request) });
  }

  if (request.method === 'DELETE') {
    return json({ authenticated: false }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }

  if (request.method !== 'POST') {
    return json({ error: 'Metode tidak didukung.' }, 405, { Allow: 'GET, POST, DELETE' });
  }

  const requestOrigin = request.headers.get('origin');
  if (requestOrigin && requestOrigin !== new URL(request.url).origin) {
    return json({ error: 'Permintaan tidak valid.' }, 403);
  }

  let submitted;
  try {
    submitted = await request.json();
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
