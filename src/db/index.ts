import path from 'node:path';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import type { Logger } from '../shared/log.js';
import * as esquema from './esquema.js';

export type Banco = NodePgDatabase<typeof esquema>;

export function conectarBanco(url: string, log: Logger): { db: Banco; pool: pg.Pool } {
  const pool = new pg.Pool({
    connectionString: url,
    max: 10,
    connectionTimeoutMillis: 3000,
    statement_timeout: 30_000,
  });
  // Sem este ouvinte, a queda de uma conexão ociosa derruba o processo.
  pool.on('error', (err) => log.error({ err }, 'conexão com o PostgreSQL perdida'));
  return { db: drizzle(pool, { schema: esquema }), pool };
}

export const migrar = (db: Banco) =>
  migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, 'migracoes') });
