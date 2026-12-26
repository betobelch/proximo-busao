import type { VeiculosDaLinha } from '../clients/index.js';
import type { Lido } from '../shared/cache.js';
import { ErroHttp } from '../shared/erros.js';
import type { Logger } from '../shared/log.js';

/** Recebe quadros prontos do protocolo SSE. */
export interface Assinante {
  enviar(quadro: string): void;
  encerrar(): void;
}

interface Canal {
  assinantes: Set<Assinante>;
  ultimo: string | null;
  proxima: NodeJS.Timeout | null;
}

export const quadroSse = (evento: string, dados: unknown, id?: string) =>
  `${id ? `id: ${id}\n` : ''}event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`;

/**
 * Uma consulta por linha acompanhada, seja qual for o número de pessoas conectadas.
 * O primeiro assinante liga o canal da linha e o último desliga. Entre instâncias da API,
 * quem evita chamadas repetidas é a trava do cache, por onde `buscar` passa.
 */
export class Distribuidor {
  private readonly canais = new Map<number, Canal>();
  private readonly batimento: NodeJS.Timeout;

  constructor(
    private readonly buscar: (linhaId: number) => Promise<Lido<VeiculosDaLinha>>,
    private readonly op: { intervaloMs: number; simulado: boolean; batimentoMs?: number },
    private readonly log: Logger,
  ) {
    // Comentário periódico: impede que proxies derrubem a conexão por inatividade.
    this.batimento = setInterval(() => {
      for (const c of this.canais.values()) for (const a of c.assinantes) a.enviar(': batimento\n\n');
    }, op.batimentoMs ?? 20_000);
    this.batimento.unref();
  }

  get estado() {
    let assinantes = 0;
    for (const c of this.canais.values()) assinantes += c.assinantes.size;
    return { linhas: this.canais.size, assinantes };
  }

  /** Devolve a função que cancela a assinatura. */
  assinar(linhaId: number, assinante: Assinante): () => void {
    let canal = this.canais.get(linhaId);
    if (canal) {
      canal.assinantes.add(assinante);
      if (canal.ultimo) assinante.enviar(canal.ultimo);
    } else {
      canal = { assinantes: new Set([assinante]), ultimo: null, proxima: null };
      this.canais.set(linhaId, canal);
      this.log.info({ linhaId }, 'linha acompanhada ao vivo');
      void this.consultar(linhaId, canal);
    }
    const c = canal;
    return () => {
      if (!c.assinantes.delete(assinante) || c.assinantes.size > 0) return;
      if (c.proxima) clearTimeout(c.proxima);
      if (this.canais.get(linhaId) === c) this.canais.delete(linhaId);
      this.log.info({ linhaId }, 'ninguém mais acompanha a linha');
    };
  }

  encerrar() {
    clearInterval(this.batimento);
    for (const c of this.canais.values()) {
      if (c.proxima) clearTimeout(c.proxima);
      for (const a of [...c.assinantes]) a.encerrar();
    }
    this.canais.clear();
  }

  private async consultar(linhaId: number, canal: Canal) {
    let espera = this.op.intervaloMs;
    try {
      const r = await this.buscar(linhaId);
      const quadro = quadroSse(
        'posicoes',
        {
          dados: r.valor,
          meta: { atualizadoEm: r.em, desatualizado: r.desatualizado, simulado: this.op.simulado },
        },
        r.em,
      );
      if (quadro !== canal.ultimo) {
        canal.ultimo = quadro;
        for (const a of canal.assinantes) a.enviar(quadro);
      }
      // Consulta de novo assim que o valor vencer, e não um intervalo inteiro depois de lê-lo.
      if (!r.desatualizado) espera = Math.max(250, Date.parse(r.em) + this.op.intervaloMs - Date.now() + 25);
    } catch (err) {
      this.log.warn({ err, linhaId }, 'falha ao atualizar a linha ao vivo');
      const detalhe = err instanceof ErroHttp ? err.message : 'Não foi possível atualizar as posições.';
      for (const a of canal.assinantes) a.enviar(quadroSse('erro', { detalhe }));
    }
    if (canal.assinantes.size > 0 && this.canais.get(linhaId) === canal)
      canal.proxima = setTimeout(() => void this.consultar(linhaId, canal), espera);
  }
}
