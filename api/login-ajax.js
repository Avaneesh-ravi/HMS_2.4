import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { query } from './_lib/db.js';
import {
  ADMIN_COOKIE_NAME,
  PORTAL_COOKIE_NAME,
  applyCorsHeaders,
  clearAuthCookie,
  extractBearerToken,
  isSuperAdminRole,
  parseCookies,
  setAuthCookie,
  signAuthToken,
  verifyAuthToken
} from './_lib/auth.js';
import { parseRequestBody, resolveHospitalIdFromDb } from './_lib/request.js';

async function verifyPasswordHash(plainPassword, storedHash) {
  if (!plainPassword || !storedHash || typeof storedHash !== 'string') {
    return { matched: false, needsUpgrade: false };
  }

  const trimmedHash = storedHash.trim();

  // Standard bcrypt hashes ($2a$, $2b$, or PHP $2y$)
  if (/^\$2[aby]\$\d{2}\$/.test(trimmedHash)) {
    const normalizedHash = trimmedHash.replace(/^\$2y\$/, '$2b$');
    const matched = await bcrypt.compare(plainPassword, normalizedHash);
    return { matched, needsUpgrade: false };
  }

  // Legacy SHA-256 hex digest (auto-upgraded to bcrypt on successful login)
  if (/^[a-f0-9]{64}$/i.test(trimmedHash)) {
    const inputHash = crypto.createHash('sha256').update(plainPassword).digest('hex');
    const matched = crypto.timingSafeEqual(
      Buffer.from(inputHash, 'hex'),
      Buffer.from(trimmedHash.toLowerCase(), 'hex')
    );
    return { matched, needsUpgrade: matched };
  }

  return { matched: false, needsUpgrade: false };
}

export default async function handler(req, res) {
  const cors = applyCorsHeaders(req, res, {
    methods: 'GET, POST, OPTIONS',
    headers: 'Content-Type, Authorization',
    allowCredentials: true,
    noStore: true
  });

  if (req.method === 'OPTIONS') {
    return res.status(cors.origin && !cors.trusted ? 403 : 200).end();
  }

  const action = String(req.query?.action || '').toLowerCase().trim();

  // Session inspection endpoint (verifies signed JWT from cookie or Authorization header)
  if (req.method === 'GET' && action === 'session') {
    const cookies = parseCookies(req);
    const bearer = extractBearerToken(req);

    const adminTokenRaw = bearer || cookies[ADMIN_COOKIE_NAME] || null;
    const portalTokenRaw = cookies[PORTAL_COOKIE_NAME] || bearer || null;

    const adminClaims = verifyAuthToken(adminTokenRaw);
    const portalClaims = verifyAuthToken(portalTokenRaw);

    const isAdminValid = Boolean(adminClaims && adminClaims.scope === 'admin');
    const isPortalValid = Boolean(
      (portalClaims && (portalClaims.scope === 'portal' || portalClaims.scope === 'admin')) ||
      isAdminValid
    );

    const effectivePortalClaims = portalClaims || adminClaims || null;

    return res.status(200).json({
      success: true,
      portalAuthenticated: isPortalValid,
      portalHospitalId: effectivePortalClaims ? effectivePortalClaims.hospital_id : null,
      portalRole: effectivePortalClaims ? effectivePortalClaims.role : null,
      adminAuthenticated: isAdminValid,
      adminHospitalId: isAdminValid ? adminClaims.hospital_id : null,
      admin: isAdminValid
        ? {
            id: adminClaims.sub,
            hospital_id: adminClaims.hospital_id,
            admin_name: adminClaims.admin_name,
            username: adminClaims.username,
            role: adminClaims.role
          }
        : null
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  if (action === 'logout-admin') {
    clearAuthCookie(req, res, ADMIN_COOKIE_NAME);
    return res.status(200).json({ success: true, message: 'Admin session cleared' });
  }

  if (action === 'logout') {
    clearAuthCookie(req, res, ADMIN_COOKIE_NAME);
    clearAuthCookie(req, res, PORTAL_COOKIE_NAME);
    return res.status(200).json({ success: true, message: 'Logged out successfully' });
  }

  try {
    const body = await parseRequestBody(req);

    const rawHospitalId = String(body.hospital_id ?? '').trim();
    const resolvedHospitalId = await resolveHospitalIdFromDb(query, rawHospitalId, null);
    if (rawHospitalId && resolvedHospitalId === null) {
      return res.status(401).json({
        success: false,
        message: 'Invalid user ID or password for this hospital. Please check your credentials.'
      });
    }
    const hospitalId = resolvedHospitalId || 0;
    const identifier = String(body.email || body.username || body.userid || '').trim().toLowerCase();
    const password = String(body.password || '').trim();
    const loginType = String(body.login_type || 'admin').toLowerCase().trim();

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username and password are required'
      });
    }

    // 1. Check hospital_admin table (database-only authentication)
    const adminRes = await query(
      `SELECT hospital_admin_id, hospital_id, admin_name, email, username, mobile, password_hash, role, status
       FROM hospital_admin
       WHERE LOWER(email) = $1
          OR LOWER(username) = $1
          OR LOWER(COALESCE(mobile, '')) = $1
       LIMIT 1`,
      [identifier]
    );

    if (adminRes.rows && adminRes.rows.length > 0) {
      const admin = adminRes.rows[0];
      const targetHid = Number(admin.hospital_id);

      if (String(admin.status || 'Active').toLowerCase() !== 'active') {
        return res.status(401).json({
          success: false,
          message: 'This administrator account is inactive.'
        });
      }

      // Strict hospital ID comparison: Admin account must belong to the selected hospital
      if (hospitalId > 0 && targetHid !== hospitalId) {
        return res.status(401).json({
          success: false,
          message: 'Invalid user ID or password for this hospital. Please check your credentials.'
        });
      }

      // Ensure target hospital exists and is Active even when logging in without explicit hospital_id
      const hospStatusRes = await query(
        `SELECT hospital_id
         FROM hospital
         WHERE hospital_id = $1
           AND COALESCE(LOWER(TRIM(status)), 'active') = 'active'
         LIMIT 1`,
        [targetHid]
      );
      if (!hospStatusRes.rows || hospStatusRes.rows.length === 0) {
        return res.status(401).json({
          success: false,
          message: 'This healthcare center is inactive or unavailable.'
        });
      }

      const { matched, needsUpgrade } = await verifyPasswordHash(password, admin.password_hash);
      if (!matched) {
        return res.status(401).json({
          success: false,
          message: 'Invalid user ID or password. Please check your credentials and try again.'
        });
      }

      // Upgrade legacy SHA-256 hashes transparently to bcrypt
      if (needsUpgrade) {
        try {
          const bcryptHash = await bcrypt.hash(password, 10);
          await query(
            'UPDATE hospital_admin SET password_hash = $1, updated_at = NOW() WHERE hospital_admin_id = $2',
            [bcryptHash, admin.hospital_admin_id]
          );
        } catch (upgradeErr) {
          console.warn('Password hash upgrade skipped:', upgradeErr.message);
        }
      }

      const userProfile = {
        hospital_admin_id: admin.hospital_admin_id,
        hospital_id: targetHid,
        admin_name: admin.admin_name,
        email: admin.email,
        username: admin.username,
        role: admin.role || 'Hospital Admin'
      };

      const portalToken = signAuthToken({
        sub: String(admin.hospital_admin_id),
        hospital_id: targetHid,
        admin_name: admin.admin_name,
        username: admin.username,
        role: userProfile.role,
        scope: 'portal'
      });

      setAuthCookie(req, res, PORTAL_COOKIE_NAME, portalToken);

      let adminToken = null;
      if (loginType !== 'portal') {
        adminToken = signAuthToken({
          sub: String(admin.hospital_admin_id),
          hospital_id: targetHid,
          admin_name: admin.admin_name,
          username: admin.username,
          role: userProfile.role,
          scope: 'admin'
        });
        setAuthCookie(req, res, ADMIN_COOKIE_NAME, adminToken);
      }

      return res.status(200).json({
        success: true,
        message: 'Login successful',
        token: adminToken || portalToken,
        portalToken,
        admin: userProfile,
        user: userProfile
      });
    }

    // 2. Check system_admin table (Super Admin database-only authentication)
    const sysRes = await query(
      `SELECT admin_id, admin_name, email, username, mobile, password_hash, role, status
       FROM system_admin
       WHERE LOWER(email) = $1
          OR LOWER(username) = $1
          OR LOWER(COALESCE(mobile, '')) = $1
       LIMIT 1`,
      [identifier]
    );

    if (sysRes.rows && sysRes.rows.length > 0) {
      const sysAdmin = sysRes.rows[0];

      if (String(sysAdmin.status || 'Active').toLowerCase() !== 'active') {
        return res.status(401).json({
          success: false,
          message: 'This administrator account is inactive.'
        });
      }

      const { matched, needsUpgrade } = await verifyPasswordHash(password, sysAdmin.password_hash);
      if (!matched) {
        return res.status(401).json({
          success: false,
          message: 'Invalid user ID or password. Please check your credentials and try again.'
        });
      }

      if (needsUpgrade) {
        try {
          const bcryptHash = await bcrypt.hash(password, 10);
          await query(
            'UPDATE system_admin SET password_hash = $1, updated_at = NOW() WHERE admin_id = $2',
            [bcryptHash, sysAdmin.admin_id]
          );
        } catch (upgradeErr) {
          console.warn('Super admin hash upgrade skipped:', upgradeErr.message);
        }
      }

      const effectiveHid = hospitalId > 0 ? hospitalId : 0;
      const role = isSuperAdminRole(sysAdmin.role) ? 'SUPER_ADMIN' : (sysAdmin.role || 'SUPER_ADMIN');
      const userProfile = {
        admin_id: sysAdmin.admin_id,
        hospital_id: effectiveHid,
        admin_name: sysAdmin.admin_name,
        email: sysAdmin.email,
        username: sysAdmin.username,
        role
      };

      const portalToken = signAuthToken({
        sub: `sys_${sysAdmin.admin_id}`,
        hospital_id: effectiveHid,
        admin_name: sysAdmin.admin_name,
        username: sysAdmin.username,
        role,
        scope: 'portal'
      });

      setAuthCookie(req, res, PORTAL_COOKIE_NAME, portalToken);

      let adminToken = null;
      if (loginType !== 'portal') {
        adminToken = signAuthToken({
          sub: `sys_${sysAdmin.admin_id}`,
          hospital_id: effectiveHid,
          admin_name: sysAdmin.admin_name,
          username: sysAdmin.username,
          role,
          scope: 'admin'
        });
        setAuthCookie(req, res, ADMIN_COOKIE_NAME, adminToken);
      }

      return res.status(200).json({
        success: true,
        message: 'Login successful',
        token: adminToken || portalToken,
        portalToken,
        admin: userProfile,
        user: userProfile
      });
    }

    return res.status(401).json({
      success: false,
      message: 'Invalid user ID or password. Please check your credentials and try again.'
    });
  } catch (error) {
    console.error('Error in login-ajax API:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to sign in right now. Please try again later.'
    });
  }
}
