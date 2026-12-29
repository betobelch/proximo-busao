import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montar } from './apoio.js';

let t: Awaited<ReturnType<typeof montar>>;
beforeAll(async () => {
  t = await montar();
});
afterAll(() => t.fechar());

describe('modo demo', () => {
  it('busca linhas com paginação', async () => {
    const r = await t.get('/linhas?busca=875A&porPagina=1');
    expect(r.status).toBe(200);
    expect(r.corpo.dados).toHaveLength(1);
    expect(r.corpo.meta).toMatchObject({
      simulado: true,
      desatualizado: false,
      paginacao: { pagina: 1, total: 2, paginas: 2 },
    });
    expect((await t.get('/linhas?busca=875A&porPagina=1&pagina=2')).corpo.dados).toHaveLength(1);
  });

  it('detalha a linha com os dois sentidos, mesmo sem busca anterior', async () => {
    const { corpo } = await t.get('/linhas/90003');
    expect(corpo.dados).toMatchObject({ letreiro: '875C-10', origem: 'TERMINAL LAPA' });
    expect(corpo.dados.sentidos.map((s: { id: number }) => s.id)).toEqual([90003, 90004]);
  });

  it('entrega veículos, paradas e previsão', async () => {
    expect((await t.get('/linhas/90001/veiculos')).corpo.dados.veiculos).toBeInstanceOf(Array);
    const paradas = (await t.get('/linhas/90001/paradas')).corpo.dados;
    expect(paradas).toHaveLength(62);
    const r = await t.get(`/paradas/${paradas[40].id}/previsao`);
    expect(r.corpo.dados.parada.nome).toBe(paradas[40].nome);
    expect(r.corpo.dados.linhas.map((l: { linha: { letreiro: string } }) => l.linha.letreiro)).toContain(
      '875A-10',
    );
  });

  it('acha paradas próximas, da mais perto para a mais longe', async () => {
    const p = (await t.get('/linhas/90001/paradas')).corpo.dados[10];
    const r = await t.get(`/paradas/proximas?lat=${p.latitude}&lng=${p.longitude}&raio=800`);
    expect(r.corpo.dados[0]).toMatchObject({ id: p.id, distanciaM: 0 });
    const d = r.corpo.dados.map((x: { distanciaM: number }) => x.distanciaM);
    expect(d).toEqual([...d].sort((a: number, b: number) => a - b));
    expect(d.at(-1)).toBeLessThanOrEqual(800);
  });

  it('erros saem no formato RFC 7807', async () => {
    const invalido = await t.get('/linhas?busca=a');
    expect(invalido.status).toBe(400);
    expect(invalido.cabecalhos['content-type']).toContain('application/problem+json');
    expect(invalido.corpo).toMatchObject({ status: 400, instance: '/linhas', erros: [{ campo: 'busca' }] });
    expect(invalido.corpo.requisicaoId).toBe(invalido.cabecalhos['x-request-id']);
    for (const url of ['/linhas/123', '/paradas/1/previsao', '/nada']) {
      const r = await t.get(url);
      expect(r.status, url).toBe(404);
      expect(r.corpo.type).toBe('urn:proximo-busao:erro:nao-encontrado');
    }
    expect((await t.get('/linhas/abc')).status).toBe(400);
    expect((await t.get('/paradas/proximas?lat=99&lng=0')).status).toBe(400);
  });

  it('informa a saúde e envia cabeçalhos de segurança', async () => {
    const r = await t.get('/saude');
    expect(r.corpo).toMatchObject({
      status: 'ok',
      modo: 'demo',
      cache: { status: 'ok' },
      banco: { status: 'ok' },
    });
    expect(r.cabecalhos['content-security-policy']).toContain("default-src 'self'");
    expect(r.cabecalhos['x-content-type-options']).toBe('nosniff');
  });

  it('publica o OpenAPI com todas as rotas', async () => {
    const { corpo } = await t.get('/docs/json');
    expect(corpo.openapi).toBe('3.1.0');
    expect(Object.keys(corpo.paths as object)).toEqual(
      expect.arrayContaining(['/linhas', '/linhas/{id}/veiculos', '/paradas/proximas', '/saude']),
    );
    expect(corpo.components.schemas).toHaveProperty('Linha');
  });
});

it('limita requisições por IP', async () => {
  const limitada = await montar({ LIMITE_REQUISICOES_POR_MINUTO: '3' });
  for (let i = 0; i < 3; i++) expect((await limitada.get('/linhas/90001')).status).toBe(200);
  const r = await limitada.get('/linhas/90001');
  expect(r.status).toBe(429);
  expect(r.corpo.type).toBe('urn:proximo-busao:erro:limite-excedido');
  expect(r.cabecalhos['retry-after']).toBeDefined();
  expect((await limitada.get('/saude')).status).toBe(200);
  await limitada.fechar();
});
