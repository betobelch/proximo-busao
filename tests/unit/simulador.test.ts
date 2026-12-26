import { describe, expect, it } from 'vitest';
import { PASTA_FIXTURES } from '../../src/clients/index.js';
import { ClienteOlhoVivo } from '../../src/clients/olho-vivo.js';
import { Simulador } from '../../src/clients/simulador.js';
import { distanciaM } from '../../src/shared/geo.js';

let agora = new Date('2026-12-22T11:00:00Z'); // terça, 08:00 em São Paulo
const relogio = () => agora;
const novo = () => new ClienteOlhoVivo(new Simulador(PASTA_FIXTURES, relogio));

describe('simulador do modo demo', () => {
  it('busca linhas por número e por nome, sem depender de acento', async () => {
    const c = novo();
    expect((await c.buscarLinhas('875a')).map((l) => l.sentido)).toEqual([1, 2]);
    expect(await c.buscarLinhas('metro')).toHaveLength(2);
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
    expect(await novo().linhasEmCirculacao()).toHaveLength(4);
    expect((await novo().buscarParadas('paulista')).length).toBeGreaterThan(0);
  });
});
