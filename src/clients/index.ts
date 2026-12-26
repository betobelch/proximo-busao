import path from 'node:path';
import type { Redis } from 'ioredis';
import type { Config } from '../config/index.js';
import type { Logger } from '../shared/log.js';
import { ClienteOlhoVivo } from './olho-vivo.js';
import { SessaoNoRedis } from './sessao.js';
import { Simulador } from './simulador.js';
import type { ClienteSptrans, Transporte } from './tipos.js';
import { TransporteHttp } from './transporte-http.js';

export type * from './tipos.js';

export const PASTA_FIXTURES = path.resolve(import.meta.dirname, '../../fixtures/demo');

export function criarCliente(
  config: Config,
  redis: Redis,
  log: Logger,
): { cliente: ClienteSptrans; transporte: Transporte } {
  const transporte = config.MODO_DEMO
    ? new Simulador(PASTA_FIXTURES)
    : new TransporteHttp(
        {
          url: config.SPTRANS_URL.replace(/\/$/, ''),
          token: config.SPTRANS_TOKEN!,
          tempoLimiteMs: config.SPTRANS_TEMPO_LIMITE_MS,
        },
        new SessaoNoRedis(redis, config.SPTRANS_TEMPO_LIMITE_MS + 2000),
        log,
      );
  return { cliente: new ClienteOlhoVivo(transporte), transporte };
}
