import { lerFixtures } from '../../clients/fixtures.js';
import type { Contexto } from '../../contexto.js';
import { horaLocal, somarDias } from '../../shared/tempo.js';
import { criarDiaSimulado } from './simular.js';

/**
 * Preenche os resumos dos últimos dias no modo demo, para o gráfico não nascer vazio.
 * As posições simuladas passam pelo mesmo cálculo do modo real.
 */
export async function semearHistoricoDemo(ctx: Contexto, dias = 7): Promise<number> {
  if (!ctx.config.MODO_DEMO) throw new Error('O histórico simulado só pode ser gerado com MODO_DEMO=true.');
  const hoje = horaLocal(new Date()).data;
  const simularDia = criarDiaSimulado(lerFixtures());
  let faixas = 0;
  for (const linha of await ctx.historico.monitoradas())
    for (let d = dias; d >= 1; d--) {
      const { posicoes, inicio } = await simularDia(linha.id, somarDias(hoje, -d));
      faixas += await ctx.historico.resumirPosicoes(linha.id, posicoes, inicio);
    }
  return faixas;
}
