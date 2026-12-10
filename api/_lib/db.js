import pg from 'pg';
const { Pool } = pg;

let pool = null;

export function getDatabaseUrlSslConfig(rawConnectionString) {
  const trimmed = String(rawConnectionString || '').trim();
  if (!trimmed) {
    return { connectionString: trimmed, ssl: { rejectUnauthorized: false } };
  }

  try {
    const parsedUrl = new URL(trimmed);
    const sslMode = (parsedUrl.searchParams.get('sslmode') || '').trim().toLowerCase();
    const sslParam = (parsedUrl.searchParams.get('ssl') || '').trim().toLowerCase();
    if (sslMode === 'disable' || sslParam === 'false' || sslParam === '0') {
      return { connectionString: trimmed, ssl: false };
    }
    // Remove sslmode/ssl params so pg-connection-string does not override ssl: { rejectUnauthorized: false } with {}
    parsedUrl.searchParams.delete('sslmode');
    parsedUrl.searchParams.delete('ssl');
    return {
      connectionString: parsedUrl.toString(),
      ssl: { rejectUnauthorized: false }
    };
  } catch (_) {
    const hasDisabledSsl = /(?:^|[?&])(?:sslmode=disable|ssl=(?:false|0))(?:&|$)/i.test(trimmed);
    if (hasDisabledSsl) {
      return { connectionString: trimmed, ssl: false };
    }
    const stripped = trimmed
      .replace(/([?&])(?:sslmode|ssl)=[^&#]*(&?)/gi, (_, prefix, trailing) =>
        prefix === '?' && trailing ? '?' : trailing ? prefix : ''
      )
      .replace(/[?&]$/, '');
    return {
      connectionString: stripped,
      ssl: { rejectUnauthorized: false }
    };
  }
}

export function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (connectionString) {
      const urlConfig = getDatabaseUrlSslConfig(connectionString);
      pool = new Pool({
        connectionString: urlConfig.connectionString,
        ssl: urlConfig.ssl,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 30000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000
      });
    } else {
      const host = process.env.DB_HOST;
      const port = parseInt(process.env.DB_PORT || '5432', 10);
      const database = process.env.DB_NAME || 'postgres';
      const user = process.env.DB_USER;
      const password = process.env.DB_PASS;

      if (!host || !user || !password) {
        throw new Error(
          'Database environment variables (DB_HOST, DB_USER, DB_PASS or DATABASE_URL) are not configured.'
        );
      }

      pool = new Pool({
        host,
        port,
        database,
        user,
        password,
        ssl: {
          rejectUnauthorized: false
        },
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 30000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000
      });
    }
  }
  return pool;
}

export async function query(text, params) {
  const p = getPool();
  return p.query(text, params);
}
