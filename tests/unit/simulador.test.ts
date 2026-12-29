import { describe, expect, it } from 'vitest';
import { lerFixtures } from '../../src/clients/fixtures.js';
import { ClienteOlhoVivo } from '../../src/clients/olho-vivo.js';
import { posicionarParadas, Simulador } from '../../src/clients/simulador.js';
import { distanciaM } from '../../src/shared/geo.js';

let agora = new Date('2026-12-22T11:00:00Z'); // terça, 08:00 em São Paulo
const relogio = () => agora;
const novo = () => new ClienteOlhoVivo(new Simulador(lerFixtures(), relogio));

interface Fixture {
  linha: { cl: number; lt: string; tl: number; sl: number };
  paradas: Array<{ cp: number; py: number; px: number }>;
  trajeto: Array<[number, number]>;
}

describe('fixtures do modo demo', () => {
  const fixtures = lerFixtures() as Fixture[];

  it('cada linha tem ida e volta, e nenhum código se repete', () => {
    expect(new Set(fixtures.map((f) => f.linha.cl)).size).toBe(fixtures.length);
    const linhas = Map.groupBy(fixtures, ({ linha }) => `${linha.lt}-${linha.tl}`);
    expect(linhas.size).toBeGreaterThan(200);
    for (const [letreiro, sentidos] of linhas)
      expect(sentidos.map((f) => f.linha.sl).sort(), letreiro).toEqual([1, 2]);
  });

  it('toda parada fica no traçado, na ordem do percurso', () => {
    for (const f of fixtures) {
      const nome = `${f.linha.lt}-${f.linha.tl}-${f.linha.sl}`;
      const posicoes = posicionarParadas(f.paradas, f.trajeto);
      expect(posicoes, nome).not.toContain(null);
      expect(posicoes, nome).toEqual([...posicoes].sort((a, b) => a! - b!));
      expect(new Set(f.paradas.map((p) => p.cp)).size, nome).toBe(f.paradas.length);
    }
  });
});

describe('posição das paradas', () => {
  // Vai 1 km para o leste, volta pela rua ao lado e termina onde começou.
  const [y, x] = [-23.55, -46.63];
  const grau = 0.001;
  const volta: Array<[number, number]> = [
    [y, x],
    [y, x + 10 * grau],
    [y + 0.3 * grau, x + 10 * grau],
    [y + 0.3 * grau, x],
  ];

  it('não pula para a volta quando a parada da ida está mais perto da rua ao lado', () => {
    const paradas = [
      [2, 0.1],
      [8, 0.16], // mais perto da volta, mas a próxima ainda é da ida
      [9, 0.1],
      [2, 0.2],
    ].map(([k, lado]) => ({ py: y + lado! * grau, px: x + k! * grau }));
    expect(posicionarParadas(paradas, volta).map((m) => Math.round(m! / 100))).toEqual([2, 8, 9, 19]);
  });

  it('devolve null para a parada fora do traçado, sem atrapalhar as outras', () => {
    const paradas = [
      { py: y, px: x + 2 * grau },
      { py: y + 20 * grau, px: x },
      { py: y, px: x + 4 * grau },
    ];
    const r = posicionarParadas(paradas, volta);
    expect(r[1]).toBeNull();
    expect(r[2]!).toBeGreaterThan(r[0]!);
  });
});

describe('simulador do modo demo', () => {
  it('busca linhas por número e por nome, sem depender de acento', async () => {
    const c = novo();
    expect((await c.buscarLinhas('875a')).map((l) => l.sentido)).toEqual([1, 2]);
    const metro = await c.buscarLinhas('metro');
    expect(metro.length).toBeGreaterThan(20);
    expect(metro.every((l) => /METR[OÔ]/.test(`${l.origem} ${l.destino}`))).toBe(true);
    expect(await c.buscarLinhas('zzz')).toEqual([]);
  });

  it('é função do relógio: duas instâncias veem os mesmos ônibus', async () => {
    expect(await novo().veiculosDaLinha(90001)).toEqual(await novo().veiculosDaLinha(90001));
  });

  it('move cada ônibus em velocidade plausível', async () => {
    const c = novo();
    const antes = await c.veiculosDaLinha(90001);
    agora = new Date(agora.getTime() + 30_000);
    const depois = new Map((await c.veiculosDaLinha(90001)).veiculos.map((v) => [v.prefixo, v]));
    expect(antes.veiculos.length).toBeGreaterThan(5);
    const deslocamentos = antes.veiculos.flatMap((v) => {
      const d = depois.get(v.prefixo);
      return d ? [distanciaM(v, d)] : [];
    });
    expect(Math.max(...deslocamentos)).toBeGreaterThan(50);
    expect(Math.max(...deslocamentos)).toBeLessThan(200); // 24 km/h
  });

  it('a previsão bate com a posição: no minuto previsto, o ônibus está na parada', async () => {
    const c = novo();
    const parada = (await c.paradasDaLinha(90001))[30]!;
    const chegada = (await c.previsaoDaParada(parada.id)).linhas.find((l) => l.linha.id === 90001)!
      .chegadas[1]!;
    const inicio = agora;
    let menor = Infinity;
    for (let s = -60; s <= 60; s += 5) {
      agora = new Date(inicio.getTime() + chegada.minutos * 60_000 + s * 1000);
      const v = (await c.veiculosDaLinha(90001)).veiculos.find((x) => x.prefixo === chegada.prefixo);
      if (v) menor = Math.min(menor, distanciaM(v, parada));
    }
    agora = inicio;
    expect(menor).toBeLessThan(60);
  });

  it('parada desconhecida não tem previsão, e linha desconhecida não tem ônibus', async () => {
    expect((await novo().previsaoDaParada(1)).linhas).toEqual([]);
    expect((await novo().veiculosDaLinha(1)).veiculos).toEqual([]);
    expect(await novo().linhasEmCirculacao()).toHaveLength(lerFixtures().length);
    expect((await novo().buscarParadas('paulista')).length).toBeGreaterThan(0);
  });
});
