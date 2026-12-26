import type { Linha } from '../../clients/index.js';
import type { Logger } from '../../shared/log.js';
import { horaLocal, instanteLocal, somarDias } from '../../shared/tempo.js';
import type { ServicoLinhas } from '../linhas/servico.js';
import {
  calcularIntervalos,
  escolherReferencias,
  INTERVALO_MAXIMO_MIN,
  resumir,
  somarPorHora,
  type Posicao,
} from './dominio.js';
import type { RepositorioHistorico, TipoDia } from './repositorio.js';

const HORA = 3_600_000;

export class ServicoHistorico {
  constructor(
    private readonly linhas: ServicoLinhas,
    private readonly repo: RepositorioHistorico,
    private readonly log: Logger,
    private readonly op: { monitoradas: string[]; retencaoDias: number },
  ) {}

  /** Traduz LINHAS_MONITORADAS: um letreiro vale pelos dois sentidos, um número é um código. */
  async monitoradas(): Promise<Linha[]> {
    const listas = await Promise.all(
      this.op.monitoradas.map(async (item) => {
        try {
          if (/^\d+$/.test(item)) return [await this.linhas.obter(Number(item))];
          const alvo = item.toUpperCase();
          const achadas = (await this.linhas.buscar(item)).valor.filter(
            (l) => l.letreiro.toUpperCase() === alvo,
          );
          if (achadas.length === 0) this.log.warn({ item }, 'linha monitorada não encontrada');
          return achadas;
        } catch (err) {
          this.log.warn({ err, item }, 'não foi possível resolver a linha monitorada');
          return [];
        }
      }),
    );
    return [...new Map(listas.flat().map((l) => [l.id, l])).values()];
  }

  /** Traz para o catálogo as paradas das linhas monitoradas, usadas em /paradas/proximas. */
  async sincronizarCatalogo() {
    for (const l of await this.monitoradas()) await this.linhas.paradas(l.id);
  }

  async coletar(): Promise<{ linhas: number; falhas: number; novas: number }> {
    const linhas = await this.monitoradas();
    let [falhas, novas] = [0, 0];
    // Uma por vez: a coleta tem folga de sobra e não faz rajadas na SPTrans.
    for (const l of linhas) {
      try {
        const r = await this.linhas.veiculos(l.id);
        novas += await this.repo.gravarPosicoes(l.id, r.valor.veiculos);
      } catch (err) {
        falhas++;
        this.log.warn({ err, linhaId: l.id }, 'falha ao coletar a linha');
      }
    }
    return { linhas: linhas.length, falhas, novas };
  }

  /** Recalcula os resumos desde a última faixa gravada, ou das últimas 48 horas. */
  async agregar(agora = new Date()): Promise<number> {
    let faixas = 0;
    for (const l of await this.monitoradas()) {
      const ultima = await this.repo.ultimaFaixa(l.id);
      const retomada = ultima ? instanteLocal(ultima.data, ultima.hora).getTime() - HORA : 0;
      const inicio = new Date(Math.max(retomada, Math.floor(agora.getTime() / HORA) * HORA - 48 * HORA));
      // A primeira faixa precisa do ônibus que passou antes dela.
      const de = new Date(inicio.getTime() - INTERVALO_MAXIMO_MIN * 60_000);
      const posicoes = await this.repo.posicoes(l.id, de, agora);
      faixas += await this.resumirPosicoes(l.id, posicoes, inicio);
    }
    return faixas;
  }

  async resumirPosicoes(linhaId: number, posicoes: Posicao[], desde: Date): Promise<number> {
    if (posicoes.length === 0) return 0;
    const referencias = escolherReferencias((await this.linhas.paradas(linhaId)).valor);
    const faixas = somarPorHora(calcularIntervalos(posicoes, referencias).filter((i) => i.em >= desde));
    await this.repo.gravarFaixas(linhaId, faixas);
    return faixas.length;
  }

  limpar(agora = new Date()): Promise<number> {
    return this.repo.apagarPosicoesAntes(new Date(agora.getTime() - this.op.retencaoDias * 24 * HORA));
  }

  async intervalos(linhaId: number, dias: number, tipoDia: TipoDia, agora = new Date()) {
    await this.linhas.obter(linhaId);
    const desde = somarDias(horaLocal(agora).data, 1 - dias);
    const [somas, diasComDados] = await Promise.all([
      this.repo.somasPorHora(linhaId, desde, tipoDia),
      this.repo.diasComDados(linhaId, desde, tipoDia),
    ]);
    const total = somas.reduce(
      (t, s) => ({
        amostras: t.amostras + s.amostras,
        somaMinutos: t.somaMinutos + s.somaMinutos,
        somaQuadrados: t.somaQuadrados + s.somaQuadrados,
      }),
      { amostras: 0, somaMinutos: 0, somaQuadrados: 0 },
    );
    return {
      desde,
      tipoDia,
      diasComDados,
      // Sem regularidade no geral: a diferença entre pico e madrugada pareceria irregularidade.
      geral: total.amostras ? { amostras: total.amostras, mediaMinutos: resumir(total).mediaMinutos } : null,
      faixas: somas.map((s) => ({ hora: s.hora, ...resumir(s) })),
    };
  }
}
