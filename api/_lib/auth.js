import crypto from 'crypto';
import jwt from 'jsonwebtoken';

export const PORTAL_COOKIE_NAME = 'hms_portal_token';
export const ADMIN_COOKIE_NAME = 'hms_admin_token';

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  const seed = process.env.DB_PASS || process.env.DATABASE_URL;
  if (seed) {
    console.warn('Warning: JWT_SECRET environment variable is not set. Deriving key from database credentials; set JWT_SECRET explicitly in production.');
    return crypto.createHmac('sha256', seed).update('hms-jwt-signing-key-v1').digest('hex');
  }
  throw new Error('JWT_SECRET environment variable is required.');
}

export function signAuthToken(payload, expiresIn = '8h') {
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn
  });
}

export function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    return jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch (err) {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch (e) {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function getTokenFromRequest(req, cookieName = ADMIN_COOKIE_NAME) {
  const bearer = extractBearerToken(req);
  if (bearer) return bearer;
  const cookies = parseCookies(req);
  return cookies[cookieName] || null;
}

function isHttpsRequest(req) {
  const proto = req.headers?.['x-forwarded-proto'] || '';
  return Boolean(process.env.VERCEL || String(proto).includes('https'));
}

export function appendCookieHeader(res, cookieStr) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [existing, cookieStr]);
  }
}

export function setAuthCookie(req, res, name, token, maxAgeSeconds = 8 * 60 * 60) {
  const parts = [
    `${name}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  appendCookieHeader(res, parts.join('; '));
}

export function clearAuthCookie(req, res, name) {
  const parts = [
    `${name}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  appendCookieHeader(res, parts.join('; '));
}

export function isSuperAdminRole(role) {
  const r = String(role || '').toUpperCase().trim();
  return r === 'SUPER_ADMIN' || r === 'SUPER ADMIN' || r === 'SUPERADMIN';
}

export function requireAdminAuth(req, res, targetHospitalId = null) {
  const token = getTokenFromRequest(req, ADMIN_COOKIE_NAME);
  const decoded = verifyAuthToken(token);

  if (!decoded || decoded.scope !== 'admin') {
    res.status(401).json({
      success: false,
      message: 'Authentication required. Please log in as an administrator.'
    });
    return null;
  }

  if (
    targetHospitalId !== null &&
    targetHospitalId !== undefined &&
    Number(targetHospitalId) > 0 &&
    !isSuperAdminRole(decoded.role) &&
    Number(decoded.hospital_id) !== Number(targetHospitalId)
  ) {
    res.status(403).json({
      success: false,
      message: 'Forbidden: you do not have permission to access another hospital.'
    });
    return null;
  }

  return decoded;
}
