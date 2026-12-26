import type { Processor } from 'bullmq';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { Config } from '../config/index.js';
import type { Logger } from '../shared/log.js';

/** O BullMQ exige conexões próprias, que esperam o Redis voltar em vez de desistir. */
export function conexaoFila(config: Config): Redis {
  const r = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  r.on('error', () => {}); // o BullMQ já repassa o erro para a fila e o worker
  return r;
}

export const PREFIXO = 'busao:fila';

export function criarFila<T>(nome: string, conexao: Redis, log: Logger): Queue<T> {
  const fila = new Queue<T>(nome, {
    connection: conexao,
    prefix: PREFIXO,
    defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 },
  });
  fila.on('error', (err) => log.error({ err, fila: nome }, 'erro na fila'));
  return fila;
}

export function criarWorker<T>(
  nome: string,
  conexao: Redis,
  log: Logger,
  processar: Processor<T>,
  concurrency = 1,
): Worker<T> {
  const w = new Worker<T>(nome, processar, { connection: conexao, prefix: PREFIXO, concurrency });
  w.on('error', (err) => log.error({ err, fila: nome }, 'erro no worker'));
  w.on('failed', (job, err) =>
    log.error({ err, fila: nome, tarefa: job?.name, tentativa: job?.attemptsMade }, 'tarefa falhou'),
  );
  return w;
}
