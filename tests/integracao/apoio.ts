import { sql } from 'drizzle-orm';
import pg from 'pg';
import { inject } from 'vitest';
import { lerConfig } from '../../src/config/index.js';
import { criarContexto, type Contexto } from '../../src/contexto.js';
import { migrar } from '../../src/db/index.js';
import { criarApp } from '../../src/http/app.js';
import { TOKEN_FALSO, URL_FALSA } from '../apoio/sptrans-falsa.js';

/** Cada arquivo de teste usa um banco e um Redis lógico só dele, para rodarem em paralelo. */
const numero = Number(process.env.VITEST_POOL_ID ?? 1);
export function urls() {
  const banco = new URL(inject('bancoUrl'));
  banco.pathname += `_${numero}`;
  const redis = new URL(inject('redisUrl'));
  redis.pathname = `/${numero}`;
  return { DATABASE_URL: banco.href, REDIS_URL: redis.href };
}

async function criarBanco() {
  const c = new pg.Client(inject('bancoUrl'));
  await c.connect();
  const nome = new URL(urls().DATABASE_URL).pathname.slice(1);
  const { rowCount } = await c.query('select 1 from pg_database where datname = $1', [nome]);
  if (!rowCount) await c.query(`create database "${nome}"`);
  await c.end();
}

export const contextoDeTeste = (env: Record<string, string> = {}): Promise<Contexto> =>
  criarContexto(
    lerConfig({
      NODE_ENV: 'test',
      LOG_NIVEL: 'silent',
      MODO_DEMO: 'true',
      ...urls(),
      LIMITE_REQUISICOES_POR_MINUTO: '1000',
      ...env,
    }),
    'teste',
  );

export const ENV_REAL = {
  MODO_DEMO: 'false',
  SPTRANS_TOKEN: TOKEN_FALSO,
  SPTRANS_URL: URL_FALSA,
  SPTRANS_TEMPO_LIMITE_MS: '1000',
  INTERVALO_MINIMO_S: '1',
};

/** Banco migrado e vazio, Redis vazio, aplicação pronta para `inject`. */
export async function montar(env: Record<string, string> = {}) {
  await criarBanco();
  const ctx = await contextoDeTeste(env);
  await migrar(ctx.db);
  await limpar(ctx);
  const app = await criarApp(ctx);
  await app.ready();
  return {
    ctx,
    app,
    get: async (url: string) => {
      const r = await app.inject(url);
      return { status: r.statusCode, corpo: r.json<any>(), cabecalhos: r.headers };
    },
    fechar: async () => {
      await app.close();
      await ctx.fechar();
    },
  };
}

export async function limpar(ctx: Contexto) {
  await ctx.redis.flushdb();
  const { rows } = await ctx.db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  if (rows.length)
    await ctx.db.execute(sql.raw(`truncate ${rows.map((r) => `"${r.tablename}"`).join(', ')} cascade`));
}
