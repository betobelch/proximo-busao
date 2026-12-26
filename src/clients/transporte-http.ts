import { setTimeout as esperar } from 'node:timers/promises';
import { ErroSptrans } from '../shared/erros.js';
import type { Logger } from '../shared/log.js';
import { Disjuntor, type OpcoesDisjuntor } from './disjuntor.js';
import type { GuardaSessao } from './sessao.js';
import type { EstadoTransporte, Transporte } from './tipos.js';

export interface OpcoesHttp {
  url: string;
  token: string;
  tempoLimiteMs: number;
  tentativas?: number;
  esperaBaseMs?: number;
  disjuntor?: OpcoesDisjuntor;
}

/** Resposta 401/403: a sessão expirou. Interno; nunca sai deste módulo. */
class SessaoExpirada extends Error {}

/**
 * Transporte autenticado da Olho Vivo.
 *
 * A API entrega um cookie no login e o derruba sem aviso. Toda a aplicação divide um cookie só:
 * quem recebe 401 renova a sessão e repete a chamada; quem chega junto espera o mesmo login.
 */
export class TransporteHttp implements Transporte {
  private login: Promise<string> | null = null;
  private sessao: EstadoTransporte['sessao'] = 'nao-iniciada';
  private ultimoSucesso: Date | null = null;
  /** Erros 4xx: repetir a mesma chamada daria o mesmo resultado. */
  private readonly definitivos = new WeakSet<object>();
  private readonly disjuntor: Disjuntor;
  private readonly tentativas: number;
  private readonly esperaBaseMs: number;

  constructor(
    private readonly op: OpcoesHttp,
    private readonly guarda: GuardaSessao,
    private readonly log: Logger,
  ) {
    this.disjuntor = new Disjuntor(op.disjuntor ?? { falhasParaAbrir: 5, esperaMs: 30_000 });
    this.tentativas = op.tentativas ?? 3;
    this.esperaBaseMs = op.esperaBaseMs ?? 300;
  }

  estado(): EstadoTransporte {
    return {
      modo: 'real',
      sessao: this.sessao,
      disjuntor: this.disjuntor.estado,
      ultimoSucessoEm: this.ultimoSucesso?.toISOString() ?? null,
    };
  }

  get(caminho: string, params: Record<string, string | number> = {}): Promise<unknown> {
    return this.disjuntor.executar(() =>
      this.comTentativas(async () => {
        const cookie = (await this.guarda.ler()) ?? (await this.autenticar(null));
        try {
          return await this.buscar(caminho, params, cookie);
        } catch (e) {
          if (!(e instanceof SessaoExpirada)) throw e;
          this.log.info('sessão da SPTrans expirou; autenticando de novo');
        }
        const novo = await this.autenticar(cookie);
        try {
          return await this.buscar(caminho, params, novo);
        } catch (e) {
          if (!(e instanceof SessaoExpirada)) throw e;
          this.sessao = 'falhou';
          throw new ErroSptrans('A SPTrans recusou uma sessão recém-criada.', 'autenticacao');
        }
      }),
    );
  }

  /** Renova a sessão. `recusado` é o cookie que acabou de falhar: se já foi trocado, usa o novo. */
  private autenticar(recusado: string | null): Promise<string> {
    this.login ??= this.renovar(recusado).finally(() => {
      this.login = null;
    });
    return this.login;
  }

  private async renovar(recusado: string | null): Promise<string> {
    const limite = Date.now() + this.op.tempoLimiteMs * 2;
    for (;;) {
      const atual = await this.guarda.ler();
      if (atual && atual !== recusado) return atual;
      const novo = await this.guarda.comTrava(async () => {
        // Relê com a trava na mão: outro processo pode ter renovado entre a leitura e a trava.
        const trocado = await this.guarda.ler();
        if (trocado && trocado !== recusado) return trocado;
        const cookie = await this.entrar();
        await this.guarda.gravar(cookie);
        return cookie;
      });
      if (novo) {
        this.sessao = 'ativa';
        return novo;
      }
      if (Date.now() > limite)
        throw new ErroSptrans('Outro processo não concluiu o login a tempo.', 'autenticacao');
      await esperar(100);
    }
  }

  private async entrar(): Promise<string> {
    const r = await this.requisitar(
      `${this.op.url}/Login/Autenticar?token=${encodeURIComponent(this.op.token)}`,
      { method: 'POST', headers: { 'content-length': '0' } },
    );
    const corpo: unknown = await this.json(r);
    if (corpo !== true) {
      this.sessao = 'falhou';
      throw new ErroSptrans('A SPTrans recusou o login. Confira o SPTRANS_TOKEN.', 'autenticacao');
    }
    const cookie = r.headers
      .getSetCookie()
      .map((c) => c.split(';', 1)[0])
      .join('; ');
    if (!cookie) throw new ErroSptrans('O login da SPTrans não devolveu cookie de sessão.', 'autenticacao');
    this.log.info('sessão da SPTrans iniciada');
    return cookie;
  }

  private async buscar(caminho: string, params: Record<string, string | number>, cookie: string) {
    const url = new URL(this.op.url + caminho);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const r = await this.requisitar(url, { headers: { cookie, accept: 'application/json' } });
    if (r.status === 401 || r.status === 403) {
      await r.body?.cancel();
      throw new SessaoExpirada();
    }
    const corpo = await this.json(r);
    this.sessao = 'ativa';
    this.ultimoSucesso = new Date();
    return corpo;
  }

  private async requisitar(url: string | URL, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(this.op.tempoLimiteMs),
      });
    } catch (e) {
      throw this.erroDeRede(e);
    }
  }

  private async json(r: Response): Promise<unknown> {
    if (!r.ok) {
      await r.body?.cancel();
      const erro = new ErroSptrans(`A SPTrans respondeu com status ${r.status}.`, 'http');
      if (r.status < 500 && r.status !== 429) this.definitivos.add(erro);
      throw erro;
    }
    let texto: string;
    try {
      texto = await r.text();
    } catch (e) {
      throw this.erroDeRede(e);
    }
    try {
      return JSON.parse(texto);
    } catch {
      throw new ErroSptrans('A SPTrans respondeu algo que não é JSON.', 'formato');
    }
  }

  private erroDeRede(e: unknown): ErroSptrans {
    // A URL do login leva o token: nenhuma mensagem de erro daqui inclui a URL.
    return e instanceof DOMException && e.name === 'TimeoutError'
      ? new ErroSptrans('A SPTrans demorou demais para responder.', 'tempo-esgotado', e)
      : new ErroSptrans('Não foi possível falar com a SPTrans.', 'rede', e);
  }

  /** Espera crescente com sorteio, para várias instâncias não repetirem ao mesmo tempo. */
  private async comTentativas<T>(fn: () => Promise<T>): Promise<T> {
    const inicio = Date.now();
    for (let i = 1; ; i++) {
      try {
        return await fn();
      } catch (e) {
        // Quem chamou está esperando: depois de um tempo limite inteiro, não insiste.
        const demorou = Date.now() - inicio >= this.op.tempoLimiteMs;
        const formato = e instanceof ErroSptrans && e.motivo === 'formato';
        if (i >= this.tentativas || demorou || formato || this.definitivos.has(e as object)) throw e;
        const espera = this.esperaBaseMs * 2 ** (i - 1) * (0.5 + Math.random());
        this.log.warn(
          {
            motivo: e instanceof ErroSptrans ? e.motivo : 'interno',
            tentativa: i,
            esperaMs: Math.round(espera),
          },
          'falha na SPTrans; tentando de novo',
        );
        await esperar(espera);
      }
    }
  }
}
