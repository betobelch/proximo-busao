import { pino, type Logger } from 'pino';
import type { Config } from '../config/index.js';

export type { Logger };

export function criarLog(config: Pick<Config, 'LOG_NIVEL'>, processo: string): Logger {
  return pino({
    level: config.LOG_NIVEL,
    base: { processo },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        '*.token',
        '*.cookie',
        '*.segredo',
        '*.chave',
      ],
      censor: '[oculto]',
    },
  });
}
