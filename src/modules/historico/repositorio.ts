import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { Veiculo } from '../../clients/index.js';
import type { Banco } from '../../db/index.js';
import { intervalosHora, posicoes } from '../../db/esquema.js';
import type { Posicao, Somas } from './dominio.js';

export type TipoDia = 'todos' | 'util' | 'sabado' | 'domingo';

const filtroDia = {
  todos: undefined,
  util: sql`extract(dow from ${intervalosHora.data}) between 1 and 5`,
  sabado: sql`extract(dow from ${intervalosHora.data}) = 6`,
  domingo: sql`extract(dow from ${intervalosHora.data}) = 0`,
};

export class RepositorioHistorico {
  constructor(private readonly db: Banco) {}

  /** Devolve quantas posições eram novas. */
  async gravarPosicoes(linhaId: number, veiculos: Veiculo[]): Promise<number> {
    const validos = veiculos.filter((v) => !Number.isNaN(Date.parse(v.atualizadoEm)));
    if (validos.length === 0) return 0;
    const r = await this.db
      .insert(posicoes)
      .values(
        validos.map((v) => ({
          linhaId,
          prefixo: v.prefixo,
          capturadaEm: new Date(v.atualizadoEm),
          latitude: v.latitude,
          longitude: v.longitude,
        })),
      )
      .onConflictDoNothing();
    return r.rowCount ?? 0;
  }

  posicoes(linhaId: number, de: Date, ate: Date): Promise<Posicao[]> {
    return this.db
      .select({
        prefixo: posicoes.prefixo,
        capturadaEm: posicoes.capturadaEm,
        latitude: posicoes.latitude,
        longitude: posicoes.longitude,
      })
      .from(posicoes)
      .where(and(eq(posicoes.linhaId, linhaId), gte(posicoes.capturadaEm, de), lt(posicoes.capturadaEm, ate)))
      .orderBy(posicoes.capturadaEm);
  }

  async ultimaFaixa(linhaId: number): Promise<{ data: string; hora: number } | null> {
    const [f] = await this.db
      .select({ data: intervalosHora.data, hora: intervalosHora.hora })
      .from(intervalosHora)
      .where(eq(intervalosHora.linhaId, linhaId))
      .orderBy(sql`${intervalosHora.data} desc, ${intervalosHora.hora} desc`)
      .limit(1);
    return f ?? null;
  }

  /** Substitui a faixa inteira, então recalcular a mesma hora não duplica nada. */
  async gravarFaixas(linhaId: number, faixas: Array<Somas & { data: string; hora: number }>) {
    if (faixas.length === 0) return;
    await this.db
      .insert(intervalosHora)
      .values(faixas.map((f) => ({ linhaId, ...f })))
      .onConflictDoUpdate({
        target: [intervalosHora.linhaId, intervalosHora.data, intervalosHora.hora],
        set: {
          amostras: sql`excluded.amostras`,
          somaMinutos: sql`excluded.soma_minutos`,
          somaQuadrados: sql`excluded.soma_quadrados`,
        },
      });
  }

  somasPorHora(linhaId: number, desde: string, tipo: TipoDia): Promise<Array<Somas & { hora: number }>> {
    return this.db
      .select({
        hora: intervalosHora.hora,
        amostras: sql<number>`sum(${intervalosHora.amostras})::int`,
        somaMinutos: sql<number>`sum(${intervalosHora.somaMinutos})`,
        somaQuadrados: sql<number>`sum(${intervalosHora.somaQuadrados})`,
      })
      .from(intervalosHora)
      .where(and(eq(intervalosHora.linhaId, linhaId), gte(intervalosHora.data, desde), filtroDia[tipo]))
      .groupBy(intervalosHora.hora)
      .orderBy(intervalosHora.hora);
  }

  async diasComDados(linhaId: number, desde: string, tipo: TipoDia): Promise<number> {
    const [r] = await this.db
      .select({ n: sql<number>`count(distinct ${intervalosHora.data})::int` })
      .from(intervalosHora)
      .where(and(eq(intervalosHora.linhaId, linhaId), gte(intervalosHora.data, desde), filtroDia[tipo]));
    return r!.n;
  }

  /** Em lotes, para não segurar a tabela durante a limpeza. */
  async apagarPosicoesAntes(limite: Date, lote = 20_000): Promise<number> {
    let total = 0;
    for (;;) {
      const r = await this.db.execute(sql`
        delete from ${posicoes} where ctid = any(array(
          select ctid from ${posicoes} where ${posicoes.capturadaEm} < ${limite.toISOString()}::timestamptz limit ${lote}
        ))`);
      total += r.rowCount ?? 0;
      if ((r.rowCount ?? 0) < lote) return total;
    }
  }
}
