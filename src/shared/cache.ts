import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { Redis } from 'ioredis';
import { SOLTAR_TRAVA } from '../clients/sessao.js';
import { ServicoIndisponivel } from './erros.js';
import type { Logger } from './log.js';

export interface Lido<T> {
  valor: T;
  /** Quando o valor foi buscado na origem. */
  em: string;
  /** A origem falhou e este é o último valor conhecido. */
  desatualizado: boolean;
}

export interface Validade {
  /** Por quanto tempo o valor é considerado atual. */
  ttlS: number;
  /** Por quanto tempo a mais ele fica guardado para o caso de a origem falhar. */
  reservaS: number;
}

interface Guardado<T> {
  valor: T;
  em: number;
}

/**
 * Cache no Redis com uma única carga por chave, mesmo entre processos.
 *
 * É ele que faz valer o intervalo mínimo entre consultas à SPTrans: enquanto o valor é atual ninguém
 * consulta, e quando vence, só quem pega a trava consulta. Sem Redis, vale a memória do processo.
 */
export class Cache {
  private readonly emCurso = new Map<string, Promise<Lido<unknown>>>();
  private readonly memoria = new Map<string, Guardado<unknown>>();

  constructor(
    private readonly redis: Redis,
    private readonly log: Logger,
    private readonly travaMs = 30_000,
  ) {}

  obter<T>(chave: string, validade: Validade, carregar: () => Promise<T>): Promise<Lido<T>> {
    const emCurso = this.emCurso.get(chave);
    if (emCurso) return emCurso as Promise<Lido<T>>;
    const p = this.resolver(`busao:cache:${chave}`, validade, carregar).finally(() =>
      this.emCurso.delete(chave),
    );
    this.emCurso.set(chave, p);
    return p;
  }

  private async resolver<T>(chave: string, v: Validade, carregar: () => Promise<T>): Promise<Lido<T>> {
    const limite = Date.now() + this.travaMs;
    for (;;) {
      const guardado = await this.ler<T>(chave);
      if (guardado && Date.now() - guardado.em < v.ttlS * 1000) return lido(guardado, false);

      const trava = await this.travar(chave);
      if (trava) {
        try {
          // Outro processo pode ter carregado entre a leitura e a trava.
          const recente = await this.ler<T>(chave);
          if (recente && Date.now() - recente.em < v.ttlS * 1000) return lido(recente, false);
          const novo = { valor: await carregar(), em: Date.now() };
          await this.gravar(chave, novo, v.ttlS + v.reservaS);
          return lido(novo, false);
        } catch (err) {
          if (!guardado) throw err;
          this.log.warn({ err, chave }, 'origem falhou; servindo o último valor conhecido');
          return lido(guardado, true);
        } finally {
          await trava();
        }
      }
      // Outro processo está carregando. Quem tem um valor antigo não espera.
      if (guardado) return lido(guardado, false);
      if (Date.now() > limite) throw new ServicoIndisponivel('A consulta demorou demais. Tente de novo.');
      await esperar(80);
    }
  }

  private async ler<T>(chave: string): Promise<Guardado<T> | null> {
    try {
      const s = await this.redis.get(chave);
      return s ? (JSON.parse(s) as Guardado<T>) : null;
    } catch {
      return (this.memoria.get(chave) as Guardado<T> | undefined) ?? null;
    }
  }

  private async gravar(chave: string, g: Guardado<unknown>, segundos: number) {
    try {
      await this.redis.set(chave, JSON.stringify(g), 'EX', segundos);
      this.memoria.delete(chave);
    } catch {
      if (this.memoria.size >= 1000) this.memoria.clear();
      this.memoria.set(chave, g);
    }
  }

  /** Devolve a função que solta a trava, ou null se ela é de outro. */
  private async travar(chave: string): Promise<(() => Promise<void>) | null> {
    const dono = randomUUID();
    const trava = `${chave}:trava`;
    try {
      if (!(await this.redis.set(trava, dono, 'PX', this.travaMs, 'NX'))) return null;
    } catch {
      return async () => {}; // sem Redis, basta a proteção de `emCurso`
    }
    return async () => {
      await this.redis.eval(SOLTAR_TRAVA, 1, trava, dono).catch(() => {});
    };
  }
}

const lido = <T>(g: Guardado<T>, desatualizado: boolean): Lido<T> => ({
  valor: g.valor,
  em: new Date(g.em).toISOString(),
  desatualizado,
});
