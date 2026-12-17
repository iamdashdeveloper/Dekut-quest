import pg from 'pg';
import { env } from './config.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

export async function assertDatabase(): Promise<void> {
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  }
  const client = await pool.connect();
  try {
    await client.query('SELECT 1');
    const { rows } = await client.query('SELECT PostGIS_Version() AS v');
    console.log(`[db] connected — PostGIS ${rows[0].v}`);
  } finally {
    client.release();
  }
}
