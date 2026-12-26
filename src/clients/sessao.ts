import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

/** Onde o cookie de sessão mora. A trava garante um só login por vez entre os processos. */
export interface GuardaSessao {
  ler(): Promise<string | null>;
  gravar(cookie: string): Promise<void>;
  /** Executa `fn` com exclusividade; devolve null se outro processo já está com a trava. */
  comTrava<T>(fn: () => Promise<T>): Promise<T | null>;
}

export class SessaoEmMemoria implements GuardaSessao {
  private cookie: string | null = null;
  async ler() {
    return this.cookie;
  }
  async gravar(cookie: string) {
    this.cookie = cookie;
  }
  comTrava<T>(fn: () => Promise<T>): Promise<T | null> {
    return fn();
  }
}

export const SOLTAR_TRAVA = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`;

/** Sessão única para a API e os workers. O Redis não deve ser exposto: o cookie vale como credencial. */
export class SessaoNoRedis implements GuardaSessao {
  private static readonly CHAVE = 'busao:sptrans:sessao';
  private static readonly TRAVA = 'busao:sptrans:sessao:trava';
  /** Cópia local: se o Redis cair, a sessão atual continua valendo neste processo. */
  private copia: string | null = null;

  constructor(
    private readonly redis: Redis,
    private readonly travaMs: number,
  ) {}

  async ler() {
    try {
      return await this.redis.get(SessaoNoRedis.CHAVE);
    } catch {
      return this.copia;
    }
  }

  async gravar(cookie: string) {
    this.copia = cookie;
    await this.redis.set(SessaoNoRedis.CHAVE, cookie, 'EX', 12 * 3600).catch(() => {});
  }

  async comTrava<T>(fn: () => Promise<T>): Promise<T | null> {
    const dono = randomUUID();
    try {
      if (!(await this.redis.set(SessaoNoRedis.TRAVA, dono, 'PX', this.travaMs, 'NX'))) return null;
    } catch {
      return fn();
    }
    try {
      return await fn();
    } finally {
      await this.redis.eval(SOLTAR_TRAVA, 1, SessaoNoRedis.TRAVA, dono).catch(() => {});
    }
  }
}
