import { PASTA_FIXTURES } from '../../clients/index.js';
import { ClienteOlhoVivo } from '../../clients/olho-vivo.js';
import { Simulador } from '../../clients/simulador.js';
import type { Contexto } from '../../contexto.js';
import { horaLocal, instanteLocal, somarDias } from '../../shared/tempo.js';
import type { Posicao } from './dominio.js';

/**
 * Preenche os resumos dos últimos dias no modo demo, para o gráfico não nascer vazio.
 * Volta o relógio do simulador e passa as posições pelo mesmo cálculo do modo real.
 */
export async function semearHistoricoDemo(ctx: Contexto, dias = 7): Promise<number> {
  if (!ctx.config.MODO_DEMO) throw new Error('O histórico simulado só pode ser gerado com MODO_DEMO=true.');
  let relogio = new Date();
  const passado = new ClienteOlhoVivo(new Simulador(PASTA_FIXTURES, () => relogio));
  const hoje = horaLocal(new Date()).data;
  let faixas = 0;
  for (const linha of await ctx.historico.monitoradas()) {
    for (let d = dias; d >= 1; d--) {
      const inicio = instanteLocal(somarDias(hoje, -d));
      const fim = instanteLocal(somarDias(hoje, 1 - d));
      const posicoes: Posicao[] = [];
      for (let t = inicio.getTime() - 2 * 3_600_000; t < fim.getTime(); t += 60_000) {
        relogio = new Date(t);
        for (const v of (await passado.veiculosDaLinha(linha.id)).veiculos)
          posicoes.push({
            prefixo: v.prefixo,
            capturadaEm: relogio,
            latitude: v.latitude,
            longitude: v.longitude,
          });
      }
      faixas += await ctx.historico.resumirPosicoes(linha.id, posicoes, inicio);
    }
  }
  return faixas;
}
