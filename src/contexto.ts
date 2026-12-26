import type { Redis } from 'ioredis';
import type pg from 'pg';
import { criarCliente, type ClienteSptrans, type Transporte } from './clients/index.js';
import type { Config } from './config/index.js';
import { conectarBanco, type Banco } from './db/index.js';
import { RepositorioHistorico } from './modules/historico/repositorio.js';
import { ServicoHistorico } from './modules/historico/servico.js';
import { RepositorioLinhas } from './modules/linhas/repositorio.js';
import { ServicoLinhas } from './modules/linhas/servico.js';
import { RepositorioParadas } from './modules/paradas/repositorio.js';
import { ServicoParadas } from './modules/paradas/servico.js';
import { Cache } from './shared/cache.js';
import { criarLog, type Logger } from './shared/log.js';
import { conectarRedis } from './shared/redis.js';

/** Tudo o que os três processos dividem. Montado uma vez, na inicialização. */
export interface Contexto {
  config: Config;
  log: Logger;
  db: Banco;
  pool: pg.Pool;
  redis: Redis;
  cliente: ClienteSptrans;
  transporte: Transporte;
  linhas: ServicoLinhas;
  paradas: ServicoParadas;
  historico: ServicoHistorico;
  fechar(): Promise<void>;
}

export async function criarContexto(config: Config, processo: string): Promise<Contexto> {
  const log = criarLog(config, processo);
  const { db, pool } = conectarBanco(config.DATABASE_URL, log);
  const redis = await conectarRedis(config.REDIS_URL, log);
  const { cliente, transporte } = criarCliente(config, redis, log);
  const cache = new Cache(redis, log);
  const repoLinhas = new RepositorioLinhas(db);
  const repoParadas = new RepositorioParadas(db);
  const linhas = new ServicoLinhas(cliente, cache, repoLinhas, repoParadas, log, config.INTERVALO_MINIMO_S);
  return {
    config,
    log,
    db,
    pool,
    redis,
    cliente,
    transporte,
    linhas,
    paradas: new ServicoParadas(cliente, cache, repoParadas, log, config.INTERVALO_MINIMO_S),
    historico: new ServicoHistorico(linhas, new RepositorioHistorico(db), log, {
      monitoradas: config.LINHAS_MONITORADAS,
      retencaoDias: config.RETENCAO_POSICOES_DIAS,
    }),
    async fechar() {
      redis.disconnect();
      await pool.end();
    },
  };
}
