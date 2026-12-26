import { sql } from 'drizzle-orm';
import { once } from 'node:events';
import { connect, type AddressInfo } from 'node:net';
import { setTimeout as esperar } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PASTA_FIXTURES } from '../../src/clients/index.js';
import { ClienteOlhoVivo } from '../../src/clients/olho-vivo.js';
import { Simulador } from '../../src/clients/simulador.js';
import { RepositorioHistorico } from '../../src/modules/historico/repositorio.js';
import { criarApp } from '../../src/http/app.js';
import { montar } from './apoio.js';

let t: Awaited<ReturnType<typeof montar>>;
let base: string;
beforeAll(async () => {
  t = await montar({ INTERVALO_MINIMO_S: '1', LINHAS_MONITORADAS: '875A-10,90003,nao-existe' });
  await t.app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
});
afterAll(() => t.fechar());

async function lerEventos(url: string, quantos: number) {
  const aborto = new AbortController();
  const r = await fetch(url, { signal: aborto.signal });
  let texto = '';
  for await (const parte of r.body!.pipeThrough(new TextDecoderStream())) {
    texto += parte;
    if (texto.split('event: posicoes').length > quantos && texto.endsWith('\n\n')) break;
  }
  aborto.abort();
  return { r, texto };
}

describe('tempo real', () => {
  it('dez clientes recebem os mesmos eventos com uma consulta por intervalo', async () => {
    const espiao = vi.spyOn(t.ctx.cliente, 'veiculosDaLinha');
    const inicio = Date.now();
    const todos = await Promise.all(
      Array.from({ length: 10 }, () => lerEventos(`${base}/linhas/90001/ao-vivo`, 3)),
    );
    const segundos = (Date.now() - inicio) / 1000;
    for (const { r, texto } of todos) {
      expect(r.headers.get('content-type')).toContain('text/event-stream');
      expect(texto).toContain('retry: 5000');
      expect(texto).toContain('"simulado":true');
    }
    expect(espiao.mock.calls.length).toBeLessThanOrEqual(Math.ceil(segundos) + 1);

    await esperar(200);
    const depois = espiao.mock.calls.length;
    await esperar(1500);
    expect(espiao.mock.calls.length).toBe(depois); // ninguém conectado, nenhuma consulta
    espiao.mockRestore();
  });

  it('linha inexistente é 404, e o excesso de conexões por IP é 429', async () => {
    expect((await fetch(`${base}/linhas/123/ao-vivo`)).status).toBe(404);
    const aborto = new AbortController();
    const abertas = await Promise.all(
      Array.from({ length: 10 }, () => fetch(`${base}/linhas/90002/ao-vivo`, { signal: aborto.signal })),
    );
    expect(abertas.every((r) => r.status === 200)).toBe(true);
    expect((await fetch(`${base}/linhas/90002/ao-vivo`)).status).toBe(429);
    aborto.abort();
    await esperar(200);
    const de_novo = new AbortController();
    expect((await fetch(`${base}/linhas/90002/ao-vivo`, { signal: de_novo.signal })).status).toBe(200);
    de_novo.abort();
  });
});

it('desliga sem travar com clientes ao vivo e conexões abertas sem uso', async () => {
  const app = await criarApp(t.ctx);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  const ociosa = connect(port, '127.0.0.1');
  await once(ociosa, 'connect');
  const viva = await fetch(`http://127.0.0.1:${port}/linhas/90001/ao-vivo`);
  const inicio = Date.now();
  await app.close();
  expect(Date.now() - inicio).toBeLessThan(2000);
  expect(await viva.text()).toContain('retry: 5000'); // terminou sem erro de rede
});

describe('histórico', () => {
  it('coleta as linhas monitoradas sem duplicar posições', async () => {
    expect((await t.ctx.historico.monitoradas()).map((l) => l.id)).toEqual([90001, 90002, 90003]);
    const repo = new RepositorioHistorico(t.ctx.db);
    const v = {
      prefixo: '1',
      acessivel: true,
      latitude: 0,
      longitude: 0,
      atualizadoEm: '2020-01-01T00:00:00.000Z',
    };
    expect(await repo.gravarPosicoes(1, [v])).toBe(1);
    expect(await repo.gravarPosicoes(1, [v])).toBe(0);
    expect(await t.ctx.historico.coletar()).toMatchObject({ linhas: 3, falhas: 0 });
    expect(await t.ctx.historico.limpar()).toBe(1);
  });

  it('agrega as posições brutas em intervalos, e agregar de novo não muda nada', async () => {
    // Quatro horas de operação simulada, gravadas minuto a minuto.
    const agora = new Date('2026-12-22T15:00:00Z');
    let relogio = agora;
    const sim = new ClienteOlhoVivo(new Simulador(PASTA_FIXTURES, () => relogio));
    const repo = new RepositorioHistorico(t.ctx.db);
    for (let m = 240; m > 0; m--) {
      relogio = new Date(agora.getTime() - m * 60_000);
      await repo.gravarPosicoes(90001, (await sim.veiculosDaLinha(90001)).veiculos);
    }
    expect(await t.ctx.historico.agregar(agora)).toBeGreaterThan(2);
    const antes = await t.ctx.historico.intervalos(90001, 30, 'util', new Date('2026-12-23T12:00:00Z'));
    await t.ctx.historico.agregar(agora);
    expect(await t.ctx.historico.intervalos(90001, 30, 'util', new Date('2026-12-23T12:00:00Z'))).toEqual(
      antes,
    );
    // O simulador programa 8 min no pico e 13 min depois das 9h, com ±45% de sorteio.
    expect(antes.geral!.mediaMinutos).toBeGreaterThan(6);
    expect(antes.geral!.mediaMinutos).toBeLessThan(18);

    const sabado = await t.ctx.historico.intervalos(90001, 30, 'sabado', new Date('2026-12-23T12:00:00Z'));
    expect(sabado.faixas).toEqual([]);
  });

  it('limpar os dados brutos preserva os resumos', async () => {
    await t.ctx.historico.limpar(new Date('2027-02-01T00:00:00Z'));
    const { rows } = await t.ctx.db.execute(
      sql`select (select count(*)::int from posicoes) p, (select count(*)::int from intervalos_hora) i`,
    );
    expect(rows[0]).toMatchObject({ p: 0 });
    expect((rows[0] as { i: number }).i).toBeGreaterThan(2);
  });

  it('expõe os intervalos, e linha sem histórico vem vazia', async () => {
    const r = await t.get('/linhas/90001/intervalos?dias=365');
    expect(r.status).toBe(200);
    expect(r.corpo.dados.faixas[0]).toHaveProperty('coeficienteVariacao');
    expect((await t.get('/linhas/90004/intervalos')).corpo.dados).toMatchObject({ geral: null, faixas: [] });
    expect((await t.get('/linhas/90001/intervalos?tipoDia=x')).status).toBe(400);
  });
});
