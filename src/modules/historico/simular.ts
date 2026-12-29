import { ClienteOlhoVivo } from '../../clients/olho-vivo.js';
import { Simulador } from '../../clients/simulador.js';
import { instanteLocal, somarDias } from '../../shared/tempo.js';
import type { Posicao } from './dominio.js';

/**
 * Devolve uma função que gera as posições de um dia inteiro, minuto a minuto, com o relógio do
 * simulador no passado. Não lê arquivos, para também rodar no navegador.
 */
export function criarDiaSimulado(fixtures: unknown[]) {
  let relogio = new Date();
  const passado = new ClienteOlhoVivo(new Simulador(fixtures, () => relogio));
  return async (linhaId: number, data: string) => {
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
  };
}
