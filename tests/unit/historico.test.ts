import { describe, expect, it } from 'vitest';
import {
  calcularIntervalos,
  detectarPassagens,
  escolherReferencias,
  resumir,
  somarPorHora,
  type Posicao,
} from '../../src/modules/historico/dominio.js';

const T0 = Date.parse('2026-12-22T11:00:00Z'); // 08:00 em São Paulo
const ponto = { latitude: -23.55, longitude: -46.63 };

/** Ônibus que anda para leste a ~20 km/h e passa pelo ponto no minuto pedido. */
const onibus = (
  prefixo: string,
  passaNoMinuto: number,
  pular: (m: number) => boolean = () => false,
): Posicao[] =>
  Array.from({ length: 21 }, (_, i) => i - 10)
    .map((k) => ({ k, minuto: passaNoMinuto + k + 0.4 }))
    .filter(({ minuto }) => !pular(minuto))
    .map(({ k, minuto }) => ({
      prefixo,
      capturadaEm: new Date(T0 + minuto * 60_000),
      latitude: ponto.latitude,
      longitude: ponto.longitude + (k + 0.4) * 0.0033,
    }));
const minuto = (d: Date) => (d.getTime() - T0) / 60_000;

describe('detecção de passagens', () => {
  it('acha o instante da passagem mesmo sem nenhuma posição perto do ponto', () => {
    const p = detectarPassagens(onibus('A', 30), ponto);
    expect(p).toHaveLength(1);
    expect(minuto(p[0]!)).toBeCloseTo(30, 1);
  });

  it('ônibus parado no ponto conta uma vez', () => {
    const parado = Array.from({ length: 8 }, (_, i) => ({
      prefixo: 'A',
      capturadaEm: new Date(T0 + i * 60_000),
      ...ponto,
    }));
    expect(detectarPassagens(parado, ponto)).toHaveLength(1);
  });

  it('ignora quem passa longe e trechos com muito tempo sem posição', () => {
    const longe = onibus('A', 30).map((p) => ({ ...p, latitude: p.latitude + 0.002 }));
    expect(detectarPassagens(longe, ponto)).toEqual([]);
    expect(
      detectarPassagens(
        onibus('A', 30, (m) => m > 26 && m < 34),
        ponto,
      ),
    ).toEqual([]);
  });
});

describe('intervalos', () => {
  it('mede o tempo entre ônibus seguidos', () => {
    const r = calcularIntervalos([...onibus('B', 22), ...onibus('A', 12), ...onibus('C', 37)], [ponto]);
    expect(r.map((i) => Math.round(i.minutos))).toEqual([10, 15]);
  });

  it('descarta intervalos que atravessam uma falha na coleta', () => {
    const cego = (m: number) => m > 25 && m < 32;
    const r = calcularIntervalos(
      [...onibus('A', 12, cego), ...onibus('B', 22, cego), ...onibus('C', 40, cego)],
      [ponto],
    );
    expect(r.map((i) => Math.round(i.minutos))).toEqual([10]);
  });

  it('descarta pausas na operação', () => {
    const ponte = Array.from({ length: 200 }, (_, i) => ({
      prefixo: 'X',
      capturadaEm: new Date(T0 + i * 60_000),
      latitude: 0,
      longitude: 0,
    }));
    expect(calcularIntervalos([...onibus('A', 10), ...onibus('B', 140), ...ponte], [ponto])).toEqual([]);
  });

  it('agrupa pela hora local da segunda passagem', () => {
    const em = (m: number) => new Date(T0 + m * 60_000);
    const r = somarPorHora([
      { em: em(10), minutos: 5 },
      { em: em(59), minutos: 7 },
      { em: em(60), minutos: 9 },
    ]);
    expect(r).toEqual([
      { data: '2026-12-22', hora: 8, amostras: 2, somaMinutos: 12, somaQuadrados: 74 },
      { data: '2026-12-22', hora: 9, amostras: 1, somaMinutos: 9, somaQuadrados: 81 },
    ]);
  });
});

describe('resumo e regularidade', () => {
  const de = (...v: number[]) =>
    resumir({
      amostras: v.length,
      somaMinutos: v.reduce((a, b) => a + b, 0),
      somaQuadrados: v.reduce((a, b) => a + b * b, 0),
    });

  it('calcula média, desvio e coeficiente de variação', () => {
    expect(de(8, 10, 12)).toEqual({
      amostras: 3,
      mediaMinutos: 10,
      desvioMinutos: 2,
      coeficienteVariacao: 0.2,
      regularidade: 'alta',
    });
  });

  it('classifica: a mesma média pode esconder serviços bem diferentes', () => {
    expect(de(10, 10, 10).regularidade).toBe('alta');
    expect(de(6, 10, 14).regularidade).toBe('media');
    expect(de(1, 1, 28).regularidade).toBe('baixa');
  });

  it('com uma amostra não inventa variação', () => {
    expect(de(10)).toMatchObject({ mediaMinutos: 10, desvioMinutos: null, regularidade: null });
  });

  it('escolhe referências longe dos terminais', () => {
    const ps = Array.from({ length: 40 }, (_, i) => ({ latitude: i, longitude: 0 }));
    expect(escolherReferencias(ps).map((p) => p.latitude)).toEqual([10, 20, 30]);
    expect(escolherReferencias(ps.slice(0, 2))).toHaveLength(2);
  });
});
