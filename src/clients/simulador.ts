import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { distanciaAoSegmento, distanciaM, type Ponto } from '../shared/geo.js';
import { hhmm, horaLocal, instanteLocal, somarDias } from '../shared/tempo.js';
import {
  LinhaBruta,
  ParadaBruta,
  type PosicaoGeralBruta,
  type PosicaoLinhaBruta,
  type PrevisaoParadaBruta,
} from './esquemas.js';
import type { EstadoTransporte, Transporte } from './tipos.js';

const Fixture = z.object({
  linha: LinhaBruta,
  paradas: z.array(ParadaBruta),
  trajeto: z.array(z.tuple([z.number(), z.number()])).min(2),
});

interface LinhaSimulada {
  linha: LinhaBruta;
  paradas: Array<ParadaBruta & { distancia: number }>;
  trajeto: Ponto[];
  /** Metros percorridos até cada ponto do trajeto. */
  acumulado: number[];
  comprimento: number;
}

interface Viagem {
  prefixo: string;
  acessivel: boolean;
  /** ms desde a época. */
  partida: number;
  /** metros por ms. */
  velocidade: number;
}

/** Sorteio reproduzível (mulberry32): o mesmo dia gera sempre as mesmas viagens. */
function sorteio(semente: number) {
  let a = semente | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Intervalo programado, em minutos, por hora de partida. Valores inventados para a demonstração. */
function programado(hora: number, fimDeSemana: boolean): number {
  if (hora < 5) return 45;
  const base = (hora >= 6 && hora < 9) || (hora >= 17 && hora < 20) ? 8 : hora >= 22 ? 24 : 13;
  return fimDeSemana ? base * 1.6 : base;
}

const lento = (hora: number) => (hora >= 7 && hora < 10) || (hora >= 17 && hora < 20);
const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();

/**
 * Origem de dados do modo demo. Responde aos mesmos caminhos e no mesmo formato da Olho Vivo,
 * então o cliente, a validação e a conversão são os de produção.
 *
 * A posição de cada ônibus é função apenas do relógio: não há estado, e a API e os workers,
 * em processos separados, veem os mesmos ônibus.
 */
export class Simulador implements Transporte {
  private readonly linhas: Map<number, LinhaSimulada>;
  private readonly viagens = new Map<string, Viagem[]>();

  constructor(
    pasta: string,
    private readonly agora: () => Date = () => new Date(),
  ) {
    this.linhas = new Map(
      fs
        .readdirSync(pasta)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => {
          const l = preparar(Fixture.parse(JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8'))));
          return [l.linha.cl, l];
        }),
    );
  }

  estado(): EstadoTransporte {
    return {
      modo: 'demo',
      sessao: 'simulada',
      disjuntor: 'fechado',
      ultimoSucessoEm: this.agora().toISOString(),
    };
  }

  async get(caminho: string, params: Record<string, string | number> = {}): Promise<unknown> {
    switch (caminho) {
      case '/Linha/Buscar':
        return this.buscarLinhas(String(params.termosBusca));
      case '/Parada/Buscar':
        return this.buscarParadas(String(params.termosBusca));
      case '/Parada/BuscarParadasPorLinha':
        return (this.linhas.get(Number(params.codigoLinha))?.paradas ?? []).map(semDistancia);
      case '/Posicao':
        return this.posicaoGeral();
      case '/Posicao/Linha':
        return this.posicaoLinha(Number(params.codigoLinha));
      case '/Previsao/Parada':
        return this.previsao(Number(params.codigoParada));
      default:
        throw new Error(`O simulador não conhece ${caminho}`);
    }
  }

  private buscarLinhas(termo: string): LinhaBruta[] {
    const t = semAcento(termo);
    return [...this.linhas.values()]
      .map((l) => l.linha)
      .filter((l) => semAcento(`${l.lt}-${l.tl} ${l.tp} ${l.ts}`).includes(t));
  }

  private buscarParadas(termo: string): ParadaBruta[] {
    const t = semAcento(termo);
    const unicas = new Map([...this.linhas.values()].flatMap((l) => l.paradas).map((p) => [p.cp, p]));
    return [...unicas.values()]
      .filter((p) => semAcento(`${p.np ?? ''} ${p.ed ?? ''}`).includes(t))
      .map(semDistancia);
  }

  private posicaoGeral(): PosicaoGeralBruta {
    const agora = this.agora();
    return {
      hr: hhmm(agora),
      l: [...this.linhas.values()].map((l) => ({
        ...resumo(l.linha),
        qv: this.emCirculacao(l, agora).length,
      })),
    };
  }

  private posicaoLinha(codigo: number): PosicaoLinhaBruta {
    const agora = this.agora();
    const l = this.linhas.get(codigo);
    return { hr: hhmm(agora), vs: l ? this.emCirculacao(l, agora).map((v) => veiculo(l, v, agora)) : [] };
  }

  private previsao(codigo: number): PrevisaoParadaBruta {
    const agora = this.agora();
    const hr = hhmm(agora);
    const atendem = [...this.linhas.values()].flatMap((l) => {
      const parada = l.paradas.find((p) => p.cp === codigo);
      return parada ? [{ l, parada }] : [];
    });
    const primeira = atendem[0]?.parada;
    if (!primeira) return { hr, p: null };
    return {
      hr,
      p: {
        cp: primeira.cp,
        np: primeira.np,
        py: primeira.py,
        px: primeira.px,
        l: atendem.map(({ l, parada }) => {
          const vs = this.emCirculacao(l, agora)
            .map((v) => ({ v, chegada: v.partida + parada.distancia / v.velocidade }))
            .filter(({ chegada }) => chegada >= agora.getTime())
            .sort((a, b) => a.chegada - b.chegada)
            .slice(0, 5)
            .map(({ v, chegada }) => ({ ...veiculo(l, v, agora), t: hhmm(new Date(chegada)) }));
          return { ...resumo(l.linha), qv: vs.length, vs };
        }),
      },
    };
  }

  private emCirculacao(l: LinhaSimulada, agora: Date): Viagem[] {
    const hoje = horaLocal(agora).data;
    // Viagens de ontem podem atravessar a meia-noite.
    return [...this.viagensDoDia(l, somarDias(hoje, -1)), ...this.viagensDoDia(l, hoje)].filter((v) => {
      const d = (agora.getTime() - v.partida) * v.velocidade;
      return d >= 0 && d <= l.comprimento;
    });
  }

  private viagensDoDia(l: LinhaSimulada, data: string): Viagem[] {
    const chave = `${l.linha.cl}:${data}`;
    const prontas = this.viagens.get(chave);
    if (prontas) return prontas;
    const inicio = instanteLocal(data);
    const aleatorio = sorteio(l.linha.cl * 100_003 + Math.floor(inicio.getTime() / 86_400_000));
    const { diaSemana } = horaLocal(inicio);
    const fimDeSemana = diaSemana === 0 || diaSemana === 6;
    const lista: Viagem[] = [];
    for (let minuto = aleatorio() * 20; minuto < 1440;) {
      const hora = Math.floor(minuto / 60);
      const kmh = (lento(hora) ? 13 : 18) * (0.92 + aleatorio() * 0.16);
      lista.push({
        prefixo: String(l.linha.cl * 100 + (lista.length % 60)),
        acessivel: aleatorio() < 0.9,
        partida: inicio.getTime() + minuto * 60_000,
        velocidade: kmh / 3600,
      });
      minuto += Math.max(1.5, programado(hora, fimDeSemana) * (0.55 + aleatorio() * 0.9));
    }
    // Só os dias em uso ficam na memória.
    if (this.viagens.size > this.linhas.size * 4) this.viagens.clear();
    this.viagens.set(chave, lista);
    return lista;
  }
}

const semDistancia = ({ distancia: _, ...p }: ParadaBruta & { distancia: number }): ParadaBruta => p;

const resumo = (l: LinhaBruta) => ({
  c: `${l.lt}-${l.tl}`,
  cl: l.cl,
  sl: l.sl,
  lt0: l.sl === 1 ? l.ts : l.tp,
  lt1: l.sl === 1 ? l.tp : l.ts,
});

function preparar(f: z.infer<typeof Fixture>): LinhaSimulada {
  const trajeto = f.trajeto.map(([latitude, longitude]) => ({ latitude, longitude }));
  const acumulado = [0];
  for (let i = 1; i < trajeto.length; i++)
    acumulado.push(acumulado[i - 1]! + distanciaM(trajeto[i - 1]!, trajeto[i]!));

  // Paradas em ordem: cada uma é procurada a partir da anterior, porque a linha pode passar
  // duas vezes pela mesma rua.
  let aPartirDe = 0;
  const paradas = f.paradas.map((p) => {
    const ponto = { latitude: p.py, longitude: p.px };
    let melhor = { metros: Infinity, distancia: aPartirDe };
    for (let i = 1; i < trajeto.length; i++) {
      if (acumulado[i]! < aPartirDe) continue;
      const s = distanciaAoSegmento(ponto, trajeto[i - 1]!, trajeto[i]!);
      const distancia = acumulado[i - 1]! + s.fracao * (acumulado[i]! - acumulado[i - 1]!);
      if (distancia >= aPartirDe && s.metros < melhor.metros - 1) melhor = { metros: s.metros, distancia };
      // Já achou uma passagem próxima e o trajeto se afastou: não pega a segunda passagem.
      if (melhor.metros < 40 && distancia > melhor.distancia + 400) break;
    }
    aPartirDe = melhor.distancia;
    return { ...p, distancia: melhor.distancia };
  });
  return { linha: f.linha, paradas, trajeto, acumulado, comprimento: acumulado.at(-1)! };
}

function veiculo(l: LinhaSimulada, v: Viagem, agora: Date) {
  const d = (agora.getTime() - v.partida) * v.velocidade;
  let [a, b] = [0, l.acumulado.length - 1];
  while (b - a > 1) {
    const meio = (a + b) >> 1;
    if (l.acumulado[meio]! <= d) a = meio;
    else b = meio;
  }
  const trecho = l.acumulado[b]! - l.acumulado[a]!;
  const f = trecho === 0 ? 0 : (d - l.acumulado[a]!) / trecho;
  const [p, q] = [l.trajeto[a]!, l.trajeto[b]!];
  const arredondar = (n: number) => Math.round(n * 1e6) / 1e6;
  return {
    p: v.prefixo,
    a: v.acessivel,
    ta: agora.toISOString(),
    py: arredondar(p.latitude + f * (q.latitude - p.latitude)),
    px: arredondar(p.longitude + f * (q.longitude - p.longitude)),
  };
}
