import type { z } from 'zod';
import { minutosEntre } from '../shared/tempo.js';
import type {
  LinhaBruta,
  ParadaBruta,
  PosicaoGeralBruta,
  PosicaoLinhaBruta,
  PrevisaoParadaBruta,
  VeiculoBruto,
} from './esquemas.js';
import type { Linha, Parada, PrevisaoDaParada, Veiculo, VeiculosDaLinha } from './tipos.js';

const horario = (h: string) => h.slice(0, 5).padStart(5, '0');

export function converterLinha(b: LinhaBruta): Linha {
  // `tp` e `ts` nomeiam os terminais principal e secundário; `sl` diz para que lado o ônibus vai.
  const [origem, destino] = b.sl === 1 ? [b.tp, b.ts] : [b.ts, b.tp];
  return { id: b.cl, letreiro: `${b.lt}-${b.tl}`, sentido: b.sl, origem, destino, circular: b.lc };
}

export function converterParada(b: Omit<ParadaBruta, 'ed'> & { ed?: string | null }): Parada {
  const endereco = b.ed?.trim() || null;
  return {
    id: b.cp,
    // Há paradas sem nome na base oficial: o endereço é mais útil que um campo vazio.
    nome: b.np?.trim() || endereco || `Parada ${b.cp}`,
    endereco,
    latitude: b.py,
    longitude: b.px,
  };
}

export function converterVeiculo(b: z.output<typeof VeiculoBruto>): Veiculo {
  const t = Date.parse(b.ta);
  return {
    prefixo: b.p,
    acessivel: b.a,
    latitude: b.py,
    longitude: b.px,
    atualizadoEm: Number.isNaN(t) ? b.ta : new Date(t).toISOString(),
  };
}

export function converterPosicaoLinha(b: z.output<typeof PosicaoLinhaBruta>): VeiculosDaLinha {
  return { horarioConsulta: horario(b.hr), veiculos: (b.vs ?? []).map(converterVeiculo) };
}

type LinhaCurta = { c: string; cl: number; sl: 1 | 2; lt0: string; lt1: string };
const linhaDoLetreiro = (l: LinhaCurta) => ({
  id: l.cl,
  letreiro: l.c,
  sentido: l.sl,
  origem: l.lt1,
  destino: l.lt0,
});

export function converterPosicaoGeral(b: z.output<typeof PosicaoGeralBruta>): Linha[] {
  return (b.l ?? []).map((l) => ({ ...linhaDoLetreiro(l), circular: false }));
}

export function converterPrevisao(b: z.output<typeof PrevisaoParadaBruta>): PrevisaoDaParada {
  return {
    horarioConsulta: horario(b.hr),
    parada: b.p ? converterParada(b.p) : null,
    linhas: (b.p?.l ?? []).map((l) => ({
      linha: linhaDoLetreiro(l),
      chegadas: l.vs
        .map((v) => ({
          ...converterVeiculo(v),
          chegadaPrevista: horario(v.t),
          minutos: minutosEntre(horario(b.hr), horario(v.t)),
        }))
        .sort((x, y) => x.minutos - y.minutos),
    })),
  };
}
