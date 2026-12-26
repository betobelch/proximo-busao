import { ErroSptrans } from '../shared/erros.js';

export interface OpcoesDisjuntor {
  falhasParaAbrir: number;
  esperaMs: number;
  agora?: () => number;
}

/**
 * Circuit breaker. Depois de N falhas seguidas, recusa chamadas por um tempo;
 * então deixa uma única chamada passar como teste e fecha se ela der certo.
 */
export class Disjuntor {
  private falhas = 0;
  private abertoAte = 0;
  private testando = false;
  private readonly agora: () => number;

  constructor(private readonly op: OpcoesDisjuntor) {
    this.agora = op.agora ?? Date.now;
  }

  get estado(): 'fechado' | 'aberto' | 'meio-aberto' {
    if (this.falhas < this.op.falhasParaAbrir) return 'fechado';
    return this.agora() < this.abertoAte ? 'aberto' : 'meio-aberto';
  }

  async executar<T>(fn: () => Promise<T>): Promise<T> {
    const estado = this.estado;
    if (estado === 'aberto' || (estado === 'meio-aberto' && this.testando))
      throw new ErroSptrans('A API da SPTrans está fora do ar. Tente de novo em instantes.', 'disjuntor');
    const teste = estado === 'meio-aberto';
    if (teste) this.testando = true;
    try {
      const r = await fn();
      this.falhas = 0;
      return r;
    } catch (e) {
      this.falhas++;
      if (this.falhas >= this.op.falhasParaAbrir) this.abertoAte = this.agora() + this.op.esperaMs;
      throw e;
    } finally {
      if (teste) this.testando = false;
    }
  }
}
