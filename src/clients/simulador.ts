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

type Fixture = z.infer<typeof Fixture>;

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
  private readonly fixtures = new Map<number, Fixture>();
  /** Traçado medido e paradas posicionadas, só das linhas já usadas: são centenas. */
  private readonly prontas = new Map<number, LinhaSimulada>();
  private readonly viagens = new Map<string, Viagem[]>();

  constructor(
    fixtures: unknown[],
    private readonly agora: () => Date = () => new Date(),
  ) {
    for (const f of fixtures) this.adicionar(f);
  }

  adicionar(fixture: unknown): void {
    const f = Fixture.parse(fixture);
    this.fixtures.set(f.linha.cl, f);
  }

  private linha(codigo: number): LinhaSimulada | undefined {
    const pronta = this.prontas.get(codigo);
    if (pronta) return pronta;
    const f = this.fixtures.get(codigo);
    if (!f) return undefined;
    const l = preparar(f);
    this.prontas.set(codigo, l);
    return l;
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
        return this.fixtures.get(Number(params.codigoLinha))?.paradas ?? [];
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
    return filtrarLinhas(
      [...this.fixtures.values()].map((f) => f.linha),
      termo,
    );
  }

  private buscarParadas(termo: string): ParadaBruta[] {
    const t = semAcento(termo);
    const unicas = new Map([...this.fixtures.values()].flatMap((f) => f.paradas).map((p) => [p.cp, p]));
    return [...unicas.values()].filter((p) => semAcento(`${p.np ?? ''} ${p.ed ?? ''}`).includes(t));
  }

  private posicaoGeral(): PosicaoGeralBruta {
    const agora = this.agora();
    return {
      hr: hhmm(agora),
      l: [...this.fixtures.keys()].map((codigo) => {
        const l = this.linha(codigo)!;
        return { ...resumo(l.linha), qv: this.emCirculacao(l, agora).length };
      }),
    };
  }

  private posicaoLinha(codigo: number): PosicaoLinhaBruta {
    const agora = this.agora();
    const l = this.linha(codigo);
    return { hr: hhmm(agora), vs: l ? this.emCirculacao(l, agora).map((v) => veiculo(l, v, agora)) : [] };
  }

  private previsao(codigo: number): PrevisaoParadaBruta {
    const agora = this.agora();
    const hr = hhmm(agora);
    const atendem = [...this.fixtures.values()].flatMap((f) => {
      if (!f.paradas.some((p) => p.cp === codigo)) return [];
      const l = this.linha(f.linha.cl)!;
      return [{ l, parada: l.paradas.find((p) => p.cp === codigo)! }];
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
    if (this.viagens.size > this.fixtures.size * 4) this.viagens.clear();
    this.viagens.set(chave, lista);
    return lista;
  }
}

/** A busca da Olho Vivo: por número ou nome dos terminais, sem depender de acento. */
export const filtrarLinhas = (linhas: LinhaBruta[], termo: string): LinhaBruta[] => {
  const t = semAcento(termo);
  return linhas.filter((l) => semAcento(`${l.lt}-${l.tl} ${l.tp} ${l.ts}`).includes(t));
};

const resumo = (l: LinhaBruta) => ({
  c: `${l.lt}-${l.tl}`,
  cl: l.cl,
  sl: l.sl,
  lt0: l.sl === 1 ? l.ts : l.tp,
  lt1: l.sl === 1 ? l.tp : l.ts,
});

function medir(coordenadas: Fixture['trajeto']) {
  const trajeto = coordenadas.map(([latitude, longitude]) => ({ latitude, longitude }));
  const acumulado = [0];
  for (let i = 1; i < trajeto.length; i++)
    acumulado.push(acumulado[i - 1]! + distanciaM(trajeto[i - 1]!, trajeto[i]!));
  return { trajeto, acumulado };
}

/** Distância até a rua a partir da qual a parada não pode ser daquele trecho. */
const LONGE_M = 80;

/**
 * Onde cada parada fica no trajeto, em metros percorridos, ou `null` se ele não passa por ela.
 *
 * A linha pode passar mais de uma vez pela mesma rua, então cada parada tem várias posições
 * possíveis. Escolhe a sequência inteira, sempre para a frente, que fica mais perto das ruas:
 * decidir parada por parada erra nas voltas, e um erro empurra todas as seguintes.
 */
export function posicionarParadas(
  paradas: Array<{ py: number; px: number }>,
  coordenadas: Fixture['trajeto'],
): Array<number | null> {
  const { trajeto, acumulado } = medir(coordenadas);
  interface Passagem {
    distancia: number;
    custo: number;
    parada: number;
    anterior: Passagem | null;
  }
  const inicio: Passagem = { distancia: 0, custo: 0, parada: -1, anterior: null };
  /** Melhores sequências até aqui, da menor para a maior distância e com custo decrescente. */
  let melhores = [inicio];
  paradas.forEach((p, parada) => {
    const ponto = { latitude: p.py, longitude: p.px };
    const novas: Passagem[] = [];
    // De cada passagem perto da parada interessa só o ponto mais próximo.
    let perto: { metros: number; distancia: number } | null = null;
    const fechar = () => {
      if (!perto) return;
      const { distancia, metros } = perto;
      const anterior = melhores.findLast((m) => m.distancia <= distancia);
      if (anterior) novas.push({ distancia, custo: anterior.custo + metros, parada, anterior });
      perto = null;
    };
    for (let i = 1; i < trajeto.length; i++) {
      const { metros, fracao } = distanciaAoSegmento(ponto, trajeto[i - 1]!, trajeto[i]!);
      const distancia = acumulado[i - 1]! + fracao * (acumulado[i]! - acumulado[i - 1]!);
      if (metros > LONGE_M) fechar();
      else if (!perto || metros < perto.metros) perto = { metros, distancia };
    }
    fechar();
    // Pular a parada custa mais que qualquer posição possível.
    const puladas = melhores.map((m) => ({ ...m, custo: m.custo + 2 * LONGE_M }));
    melhores = [];
    for (const m of [...puladas, ...novas].sort((x, y) => x.distancia - y.distancia || x.custo - y.custo))
      if (m.custo < (melhores.at(-1)?.custo ?? Infinity)) melhores.push(m);
  });
  const posicoes = paradas.map((): number | null => null);
  for (let m: Passagem | null = melhores.at(-1)!; m; m = m.anterior)
    if (m.parada >= 0) posicoes[m.parada] = m.distancia;
  return posicoes;
}

function preparar(f: Fixture): LinhaSimulada {
  const { trajeto, acumulado } = medir(f.trajeto);
  const posicoes = posicionarParadas(f.paradas, f.trajeto);
  let ultima = 0;
  const paradas = f.paradas.map((p, i) => ({ ...p, distancia: (ultima = posicoes[i] ?? ultima) }));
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
