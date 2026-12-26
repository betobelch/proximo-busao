import type { PrevisaoDaParada } from '../../clients/index.js';
import { horaLocal, minutosDoDia, somarDias } from '../../shared/tempo.js';

export interface Janela {
  dias: number[];
  /** HH:MM em São Paulo. */
  horaInicio: string;
  /** HH:MM. Menor que o início: a janela termina no dia seguinte. */
  horaFim: string;
}

/** Conteúdo de um aviso. É também o corpo do webhook. */
export interface Aviso {
  linha: { id: number; letreiro: string; destino: string };
  parada: { id: number; nome: string };
  prefixo: string;
  minutos: number;
  chegadaPrevista: string;
}

/**
 * A janela aberta agora, identificada pelo dia em que começou, ou null.
 * Uma janela de sexta das 23:00 às 01:00 continua sendo a de sexta à 00:30 de sábado.
 */
export function janelaAberta(j: Janela, agora: Date): string | null {
  const { data, hora, minuto, diaSemana } = horaLocal(agora);
  const m = hora * 60 + minuto;
  const [inicio, fim] = [minutosDoDia(j.horaInicio), minutosDoDia(j.horaFim)];
  if (inicio <= fim) return m >= inicio && m <= fim && j.dias.includes(diaSemana) ? data : null;
  if (m >= inicio) return j.dias.includes(diaSemana) ? data : null;
  if (m <= fim) return j.dias.includes((diaSemana + 6) % 7) ? somarDias(data, -1) : null;
  return null;
}

/** O ônibus mais próximo da linha, se já estiver a no máximo `minutos` da parada. */
export function escolherOnibus(previsao: PrevisaoDaParada, linhaId: number, minutos: number) {
  const linha = previsao.linhas.find((l) => l.linha.id === linhaId);
  const proximo = linha?.chegadas.reduce<(typeof linha.chegadas)[number] | null>(
    (melhor, c) => (melhor && melhor.minutos <= c.minutos ? melhor : c),
    null,
  );
  return linha && proximo && proximo.minutos <= minutos ? { linha: linha.linha, chegada: proximo } : null;
}

export function textoDoAviso(a: Aviso): string {
  const quando = a.minutos === 0 ? 'chegando agora' : `a ${a.minutos} min`;
  return `Ônibus ${a.linha.letreiro} (${a.linha.destino}) ${quando} da parada ${a.parada.nome}. Previsão: ${a.chegadaPrevista}.`;
}
