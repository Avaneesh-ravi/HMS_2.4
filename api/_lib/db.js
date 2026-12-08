import pg from 'pg';
const { Pool } = pg;

let pool = null;

export function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (connectionString) {
      pool = new Pool({
        connectionString,
        ssl: { rejectUnauthorized: false },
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
