import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'kasmawar_admin_session';

export function sessionCookie(value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

export function createSessionToken(username, secret, expiresAt) {
  const payload = Buffer.from(JSON.stringify({ user: username, exp: expiresAt })).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function hasAdminSession(request) {
  const username = process.env.ADMIN_USERNAME;
  const secret = process.env.SESSION_SECRET;
  if (!username || !secret || secret.length < 32) return false;

  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)kasmawar_admin_session=([^;]*)/);
  if (!match) return false;

  const [payload, provided, extra] = match[1].split('.');
  if (!payload || !provided || extra) return false;

  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false;

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return session.user === username && Number(session.exp) > Date.now();
  } catch {
    return false;
  }
}
