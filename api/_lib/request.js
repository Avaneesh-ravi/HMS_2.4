/**
 * Shared request parsing and hospital identifier resolution helpers
 * for HMS 2.4 Vercel serverless API routes.
 */

const MAX_PG_INT = 2147483647;

/**
 * Parses a strict positive 32-bit integer hospital identifier synchronously.
 * Returns `defaultId` if missing, empty, non-numeric, or out of range.
 *
 * @param {string|number|null|undefined} rawId
 * @param {number|null} [defaultId=null]
 * @returns {number|null}
 */
export function resolveHospitalId(rawId, defaultId = null) {
  const str = String(rawId ?? '').trim();
  if (!str || !/^\d+$/.test(str)) return defaultId;

  const num = Number(str);
  if (!Number.isSafeInteger(num) || num <= 0 || num > MAX_PG_INT) {
    return defaultId;
  }
  return num;
}

/**
 * Resolves a hospital identifier against PostgreSQL `hospital` (supporting numeric
 * `hospital_id`, `slug`, `hospital_code`, and exact `name`), returning `defaultId`
 * when empty or unmatched. Database query errors propagate to the caller so routes
 * surface HTTP 500 instead of silently falling back.
 *
 * @param {(sql: string, params?: any[]) => Promise<{ rows: any[] }>} queryFn
 * @param {string|number|null|undefined} rawId
 * @param {number|null} [defaultId=null]
 * @returns {Promise<number|null>}
 */
export async function resolveHospitalIdFromDb(queryFn, rawId, defaultId = null) {
  const rawStr = String(rawId ?? '').trim();
  if (!rawStr) return defaultId;

  if (typeof queryFn !== 'function') {
    return defaultId;
  }

  const numericId = resolveHospitalId(rawStr, null);
  if (numericId !== null) {
    const res = await queryFn(
      `SELECT hospital_id
       FROM hospital
       WHERE hospital_id = $1
         AND COALESCE(LOWER(TRIM(status)), 'active') = 'active'
       LIMIT 1`,
      [numericId]
    );
    if (res?.rows?.length > 0) {
      const dbId = Number(res.rows[0].hospital_id);
      if (Number.isInteger(dbId) && dbId > 0 && dbId <= MAX_PG_INT) {
        return dbId;
      }
    }
    return defaultId;
  }

  const res = await queryFn(
    `SELECT hospital_id
     FROM hospital
     WHERE COALESCE(LOWER(TRIM(status)), 'active') = 'active'
       AND (
         LOWER(TRIM(COALESCE(slug, ''))) = LOWER($1)
         OR LOWER(TRIM(COALESCE(hospital_code, ''))) = LOWER($1)
         OR LOWER(TRIM(COALESCE(name, ''))) = LOWER($1)
       )
     ORDER BY hospital_id ASC
     LIMIT 1`,
    [rawStr]
  );
  if (res?.rows?.length > 0) {
    const dbId = Number(res.rows[0].hospital_id);
    if (Number.isInteger(dbId) && dbId > 0 && dbId <= MAX_PG_INT) {
      return dbId;
    }
  }

  return defaultId;
}

/**
 * Validates that a raw hospital identifier is a strict positive 32-bit integer ID.
 *
 * @param {string|number|null|undefined} rawId
 * @returns {{ valid: boolean, hospitalId: number | null, error?: string }}
 */
export function validateHospitalId(rawId) {
  if (rawId === undefined || rawId === null || String(rawId).trim() === '') {
    return { valid: false, hospitalId: null, error: 'hospital_id is required' };
  }

  const str = String(rawId).trim();
  const resolved = resolveHospitalId(str, null);
  if (!Number.isInteger(resolved) || resolved <= 0) {
    return { valid: false, hospitalId: null, error: 'Invalid hospital_id format' };
  }

  return { valid: true, hospitalId: resolved };
}

/**
 * Parses a multipart/form-data Buffer into UTF-8 form field strings.
 *
 * @param {Buffer} buffer
 * @param {string} boundary
 * @returns {Record<string, string>}
 */
export function parseMultipart(buffer, boundary) {
  const result = {};
  if (!buffer || !boundary) return result;

  const str = buffer.toString('binary');
  const parts = str.split('--' + boundary);

  for (const part of parts) {
    if (part.includes('Content-Disposition: form-data;')) {
      const match = part.match(/name="([^"]+)"/);
      if (match) {
        const name = match[1];
        const headerEnd = part.indexOf('\r\n\r\n');
        if (headerEnd !== -1) {
          let value = part.substring(headerEnd + 4);
          if (value.endsWith('\r\n')) {
            value = value.substring(0, value.length - 2);
          }
          result[name] = Buffer.from(value, 'binary').toString('utf-8').trim();
        }
      }
    }
  }
  return result;
}

/**
 * Parses JSON, multipart/form-data, or application/x-www-form-urlencoded request bodies.
 * Preserves pre-parsed `req.body` objects from Vercel/Express runtimes.
 *
 * @param {import('http').IncomingMessage & { body?: any }} req
 * @returns {Promise<Record<string, any>>}
 */
export async function parseRequestBody(req) {
  if (!req) return {};

  const body = req.body;
  if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
    return body;
  }

  let rawBuffer = null;
  if (Buffer.isBuffer(body)) {
    rawBuffer = body;
  } else if (typeof body === 'string') {
    rawBuffer = Buffer.from(body, 'utf-8');
  } else {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    rawBuffer = chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0);
  }

  if (!rawBuffer || rawBuffer.length === 0) {
    return {};
  }

  const contentType = String(req.headers?.['content-type'] || '');
  if (contentType.includes('multipart/form-data')) {
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (match) {
      const boundary = (match[1] || match[2] || '').trim();
      if (boundary) {
        return parseMultipart(rawBuffer, boundary);
      }
    }
    return {};
  }

  const rawStr = rawBuffer.toString('utf-8');
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(rawStr);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  try {
    const parsed = JSON.parse(rawStr);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    const params = new URLSearchParams(rawStr);
    return Object.fromEntries(params.entries());
  }
}
