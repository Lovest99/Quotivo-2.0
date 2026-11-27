import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    const isVercel = Boolean(process.env.VERCEL);
    const needsSsl =
      Boolean(connectionString) &&
      (connectionString!.includes('sslmode=require') ||
        connectionString!.includes('supabase') ||
        connectionString!.includes('neon') ||
        connectionString!.includes('vercel-storage') ||
        process.env.DATABASE_SSL === 'true');

    global._postgresPool = new Pool(
      connectionString && connectionString.trim() !== ''
        ? {
            connectionString,
            ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
            max: isVercel ? 5 : 10,
            idleTimeoutMillis: isVercel ? 10000 : 30000,
            connectionTimeoutMillis: 15000,
          }
        : {
            host: process.env.SQL_HOST,
            port: process.env.SQL_PORT ? Number(process.env.SQL_PORT) : undefined,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
            max: isVercel ? 5 : 10,
            idleTimeoutMillis: isVercel ? 10000 : 30000,
            connectionTimeoutMillis: 15000,
          }
    );

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
