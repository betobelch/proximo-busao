import { lerFixtures } from '../../clients/fixtures.js';
import { ClienteOlhoVivo } from '../../clients/olho-vivo.js';
import { Simulador } from '../../clients/simulador.js';
import type { Contexto } from '../../contexto.js';
import { horaLocal, instanteLocal, somarDias } from '../../shared/tempo.js';
import type { Posicao } from './dominio.js';

let relogio = new Date();
let passado: ClienteOlhoVivo | null = null;

/** Posições de um dia inteiro, minuto a minuto, com o relógio do simulador no passado. */
export async function simularDia(linhaId: number, data: string) {
  passado ??= new ClienteOlhoVivo(new Simulador(lerFixtures(), () => relogio));
  const inicio = instanteLocal(data);
  const fim = instanteLocal(somarDias(data, 1));
  const posicoes: Posicao[] = [];
  // Começa duas horas antes: a primeira faixa precisa do ônibus anterior.
  for (let t = inicio.getTime() - 2 * 3_600_000; t < fim.getTime(); t += 60_000) {
    relogio = new Date(t);
    for (const { prefixo, latitude, longitude } of (await passado.veiculosDaLinha(linhaId)).veiculos)
      posicoes.push({ prefixo, capturadaEm: relogio, latitude, longitude });
  }
  return { posicoes, inicio };
}

/**
 * Preenche os resumos dos últimos dias no modo demo, para o gráfico não nascer vazio.
 * As posições simuladas passam pelo mesmo cálculo do modo real.
 */
export async function semearHistoricoDemo(ctx: Contexto, dias = 7): Promise<number> {
  if (!ctx.config.MODO_DEMO) throw new Error('O histórico simulado só pode ser gerado com MODO_DEMO=true.');
  const hoje = horaLocal(new Date()).data;
  let faixas = 0;
  for (const linha of await ctx.historico.monitoradas())
    for (let d = dias; d >= 1; d--) {
      const { posicoes, inicio } = await simularDia(linha.id, somarDias(hoje, -d));
      faixas += await ctx.historico.resumirPosicoes(linha.id, posicoes, inicio);
    }
  return faixas;
}
