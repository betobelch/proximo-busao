import { distanciaAoSegmento, type Ponto } from '../../shared/geo.js';
import { horaLocal } from '../../shared/tempo.js';

export interface Posicao extends Ponto {
  prefixo: string;
  capturadaEm: Date;
}

const MIN = 60_000;
/** Mais que isso sem posição de um ônibus, e não dá para saber por onde ele passou. */
const SILENCIO_MAXIMO = 5 * MIN;
/** O ônibus passou pela parada se o caminho entre duas posições chega a esta distância dela. */
const RAIO_M = 80;
/** Duas aproximações mais juntas que isso são a mesma passagem (parado no ponto, no semáforo). */
const MESMA_PASSAGEM = 10 * MIN;
/** Intervalos maiores que isso são pausa na operação, não espera. */
export const INTERVALO_MAXIMO_MIN = 120;

/** Momentos em que um ônibus passou pelo ponto. `posicoes`: de um só ônibus, em ordem de tempo. */
export function detectarPassagens(posicoes: Posicao[], ponto: Ponto): Date[] {
  const passagens: Array<{ em: number; ultima: number; metros: number }> = [];
  for (let i = 1; i < posicoes.length; i++) {
    const a = posicoes[i - 1]!;
    const b = posicoes[i]!;
    const duracao = b.capturadaEm.getTime() - a.capturadaEm.getTime();
    if (duracao <= 0 || duracao > SILENCIO_MAXIMO) continue;
    const { metros, fracao } = distanciaAoSegmento(ponto, a, b);
    if (metros > RAIO_M) continue;
    const em = a.capturadaEm.getTime() + fracao * duracao;
    const anterior = passagens.at(-1);
    if (anterior && em - anterior.ultima < MESMA_PASSAGEM) {
      anterior.ultima = em;
      if (metros < anterior.metros) Object.assign(anterior, { em, metros });
    } else passagens.push({ em, ultima: em, metros });
  }
  return passagens.map((p) => new Date(p.em));
}

export interface Intervalo {
  /** Passagem do segundo ônibus: é a hora dela que define a faixa. */
  em: Date;
  minutos: number;
}

/** Intervalos entre ônibus seguidos em cada ponto de referência. */
export function calcularIntervalos(posicoes: Posicao[], referencias: Ponto[]): Intervalo[] {
  const ordenadas = [...posicoes].sort((a, b) => a.capturadaEm.getTime() - b.capturadaEm.getTime());
  const porOnibus = Map.groupBy(ordenadas, (p) => p.prefixo);

  // Coleta interrompida: um ônibus pode ter passado sem ser visto, e o intervalo sairia inflado.
  const lacunas: Array<[number, number]> = [];
  for (let i = 1; i < ordenadas.length; i++) {
    const [a, b] = [ordenadas[i - 1]!.capturadaEm.getTime(), ordenadas[i]!.capturadaEm.getTime()];
    if (b - a > SILENCIO_MAXIMO) lacunas.push([a, b]);
  }

  return referencias.flatMap((ponto) => {
    const passagens = [...porOnibus.values()]
      .flatMap((ps) => detectarPassagens(ps, ponto))
      .map((d) => d.getTime())
      .sort((a, b) => a - b);
    return passagens.slice(1).flatMap((ate, i) => {
      const de = passagens[i]!;
      const minutos = (ate - de) / MIN;
      const cego = lacunas.some(([a, b]) => a < ate && b > de);
      return cego || minutos > INTERVALO_MAXIMO_MIN ? [] : [{ em: new Date(ate), minutos }];
    });
  });
}

/** Três paradas no miolo da linha: longe dos terminais, onde os ônibus ficam parados. */
export function escolherReferencias<T extends Ponto>(paradas: T[]): T[] {
  if (paradas.length <= 3) return paradas;
  return [0.25, 0.5, 0.75].map((f) => paradas[Math.floor(paradas.length * f)]!);
}

export interface Somas {
  amostras: number;
  somaMinutos: number;
  somaQuadrados: number;
}

export function somarPorHora(intervalos: Intervalo[]): Array<Somas & { data: string; hora: number }> {
  const faixas = new Map<string, Somas & { data: string; hora: number }>();
  for (const { em, minutos } of intervalos) {
    const { data, hora } = horaLocal(em);
    const chave = `${data} ${hora}`;
    const s = faixas.get(chave) ?? { data, hora, amostras: 0, somaMinutos: 0, somaQuadrados: 0 };
    s.amostras++;
    s.somaMinutos += minutos;
    s.somaQuadrados += minutos * minutos;
    faixas.set(chave, s);
  }
  return [...faixas.values()];
}

export type Regularidade = 'alta' | 'media' | 'baixa';

/**
 * Média, desvio padrão e regularidade. O coeficiente de variação (desvio ÷ média) é a medida de
 * regularidade do Transit Capacity and Quality of Service Manual; aqui as faixas A–B viram "alta",
 * C–D "média" e E–F "baixa".
 */
export function resumir({ amostras, somaMinutos, somaQuadrados }: Somas) {
  const media = amostras ? somaMinutos / amostras : 0;
  // Com uma amostra só não existe variação para medir.
  const desvio =
    amostras > 1 ? Math.sqrt(Math.max(0, (somaQuadrados - amostras * media * media) / (amostras - 1))) : null;
  const cv = desvio === null || media === 0 ? null : desvio / media;
  const regularidade: Regularidade | null =
    cv === null ? null : cv <= 0.3 ? 'alta' : cv <= 0.52 ? 'media' : 'baixa';
  const arredondar = (n: number | null, casas: number) => (n === null ? null : Number(n.toFixed(casas)));
  return {
    amostras,
    mediaMinutos: arredondar(media, 1)!,
    desvioMinutos: arredondar(desvio, 1),
    coeficienteVariacao: arredondar(cv, 2),
    regularidade,
  };
}
