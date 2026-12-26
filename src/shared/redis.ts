import { once } from 'node:events';
import { Redis } from 'ioredis';
import type { Logger } from './log.js';

/** Conexão para cache e limites: falha rápido, porque há alternativa quando o Redis cai. */
export async function conectarRedis(url: string, log: Logger): Promise<Redis> {
  const redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    commandTimeout: 2000,
    connectTimeout: 3000,
    // Sem conexão, o comando falha na hora em vez de esperar a reconexão com a requisição parada.
    enableOfflineQueue: false,
  });
  let avisou = false;
  redis.on('error', (err) => {
    if (!avisou) log.error({ err }, 'Redis indisponível');
    avisou = true;
  });
  redis.on('ready', () => (avisou = false));
  // Dá uma chance à primeira conexão; se falhar, a aplicação sobe degradada e o ioredis segue tentando.
  await once(redis, 'ready', { signal: AbortSignal.timeout(3000) }).catch(() => {});
  return redis;
}
