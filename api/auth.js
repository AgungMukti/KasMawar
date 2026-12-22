import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'kasmawar_admin_session';
const SESSION_SECONDS = 60 * 60 * 8;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

function cookieValue(request) {
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]*)`));
  return match ? match[1] : '';
}

function signature(value, secret) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function validSession(request, secret) {
  const token = cookieValue(request);
  const [payload, provided, extra] = token.split('.');
  if (!payload || !provided || extra) return false;

  const expected = signature(payload, secret);
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false;

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return session.user === process.env.ADMIN_USERNAME && Number(session.exp) > Date.now();
  } catch {
    return false;
  }
}

function cookie(value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

async function handler(request) {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!username || !password || !secret || secret.length < 32) {
    return json({ error: 'Login belum dikonfigurasi.' }, 503);
  }

  if (request.method === 'GET') {
    return json({ authenticated: validSession(request, secret) });
  }

  if (request.method === 'DELETE') {
    return json({ authenticated: false }, 200, { 'Set-Cookie': cookie('', 0) });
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

  const payload = Buffer.from(JSON.stringify({ user: username, exp: Date.now() + SESSION_SECONDS * 1000 })).toString('base64url');
  const token = `${payload}.${signature(payload, secret)}`;
  return json({ authenticated: true }, 200, { 'Set-Cookie': cookie(token, SESSION_SECONDS) });
}

export default { fetch: handler };
