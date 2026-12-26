import { setTimeout as esperar } from 'node:timers/promises';
import { HttpResponse } from 'msw';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarSptransFalsa } from '../apoio/sptrans-falsa.js';
import { contextoDeTeste, ENV_REAL, limpar, montar } from './apoio.js';

const falsa = criarSptransFalsa();
const { estado } = falsa;
let t: Awaited<ReturnType<typeof montar>>;

beforeAll(async () => {
  falsa.servidor.listen();
  t = await montar(ENV_REAL);
});
afterAll(async () => {
  await t.fechar();
  falsa.servidor.close();
});
beforeEach(async () => {
  falsa.reiniciar();
  await limpar(t.ctx);
  estado.respostas = {
    '/Linha/Buscar': [{ cl: 1273, lc: false, lt: '8000', sl: 1, tl: 10, tp: 'RAMOS', ts: 'LAPA' }],
    '/Posicao/Linha': {
      hr: '10:00',
      vs: [{ p: 11433, a: true, ta: '2026-12-25T13:00:00Z', py: -23.5, px: -46.6 }],
    },
    '/Posicao': { hr: '10:00', l: [{ c: '8000-10', cl: 1273, sl: 1, lt0: 'LAPA', lt1: 'RAMOS', qv: 1 }] },
  };
});
const erro500 = () => new HttpResponse(null, { status: 500 });

describe('API com a SPTrans simulada', () => {
  it('a sessão expira no meio do uso e a requisição seguinte funciona', async () => {
    expect((await t.get('/linhas/1273/veiculos')).status).toBe(200);
    falsa.expirarSessao();
    await esperar(1100); // vence o cache
    const r = await t.get('/linhas/1273/veiculos');
    expect(r.status).toBe(200);
    expect(r.corpo.dados.veiculos[0].prefixo).toBe('11433');
    expect(r.corpo.meta).toMatchObject({ simulado: false, desatualizado: false });
    expect(estado.logins).toBe(2);
  });

  it('muitas requisições simultâneas viram uma consulta e um login', async () => {
    await t.get('/linhas/1273');
    const antes = estado.consultas;
    await Promise.all(Array.from({ length: 50 }, () => t.get('/linhas/1273/veiculos')));
    expect(estado.consultas - antes).toBe(1);
    expect(estado.logins).toBe(1);
  });

  it('dois processos dividem a sessão e o cache', async () => {
    const outro = await contextoDeTeste(ENV_REAL);
    await t.get('/linhas/1273');
    const antes = estado.consultas;
    await Promise.all([outro.linhas.veiculos(1273), t.ctx.linhas.veiculos(1273)]);
    expect(estado.consultas - antes).toBe(1);
    expect(estado.logins).toBe(1);
    await outro.fechar();
  });

  it('com a SPTrans fora do ar, serve o último valor e avisa', async () => {
    await t.get('/linhas/1273/veiculos');
    await esperar(1100);
    estado.fila = Array.from({ length: 10 }, () => erro500);
    const r = await t.get('/linhas/1273/veiculos');
    expect(r.status).toBe(200);
    expect(r.corpo.meta.desatualizado).toBe(true);
  });

  it('sem valor guardado, responde 502 sem expor detalhes internos', async () => {
    estado.fila = Array.from({ length: 10 }, () => erro500);
    const r = await t.get('/linhas?busca=nova');
    expect(r.status).toBe(502);
    expect(r.corpo.type).toBe('urn:proximo-busao:erro:sptrans-http');
    expect(JSON.stringify(r.corpo)).not.toContain('token');
  });
});

it('sem Redis, a API continua respondendo e /saude mostra a degradação', async () => {
  const sem = await contextoDeTeste({ ...ENV_REAL, REDIS_URL: 'redis://127.0.0.1:1' });
  const { criarApp } = await import('../../src/http/app.js');
  const app = await criarApp(sem);
  expect((await app.inject('/linhas/1273/veiculos')).statusCode).toBe(200);
  expect((await app.inject('/saude')).json()).toMatchObject({
    status: 'degradado',
    cache: { status: 'falha' },
  });
  await app.close();
  await sem.fechar();
});
