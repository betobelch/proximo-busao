import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { instanteLocal } from '../../src/shared/tempo.js';
import { limpar, montar } from './apoio.js';

let t: Awaited<ReturnType<typeof montar>>;
let receptor: Server;
let url: string;
let recebidos: Array<{ headers: IncomingHttpHeaders; corpo: string }> = [];
let status = 200;

const enviadas: Array<{ chat_id: string; text: string }> = [];
let bloqueado = false;
const telegram = setupServer(
  http.post('https://api.telegram.org/bot*/getMe', () =>
    HttpResponse.json({ ok: true, result: { username: 'BusaoTesteBot' } }),
  ),
  http.post('https://api.telegram.org/bot*/sendMessage', async ({ request }) => {
    if (bloqueado) return HttpResponse.json({ ok: false, error_code: 403 }, { status: 403 });
    enviadas.push((await request.json()) as (typeof enviadas)[number]);
    return HttpResponse.json({ ok: true, result: {} });
  }),
);

const PARADA = 370010319;
let minutos: number;
beforeAll(async () => {
  telegram.listen({ onUnhandledFrame: 'bypass' });
  t = await montar({
    WEBHOOK_PERMITIR_REDE_LOCAL: 'true',
    TELEGRAM_BOT_TOKEN: '1:falso',
    INTERVALO_MINIMO_S: '1',
  });
  receptor = createServer((req, res) => {
    let corpo = '';
    req.on('data', (d: Buffer) => (corpo += d.toString()));
    req.on('end', () => {
      recebidos.push({ headers: req.headers, corpo });
      res.writeHead(status).end();
    });
  }).listen(0, '127.0.0.1');
  await once(receptor, 'listening');
  url = `http://127.0.0.1:${(receptor.address() as AddressInfo).port}/busao`;
  // A hora do teste não pode mudar o resultado: a previsão é fixa, com o ônibus a `minutos`.
  vi.spyOn(t.ctx.cliente, 'previsaoDaParada').mockImplementation(async () => ({
    horarioConsulta: '08:00',
    parada: null,
    linhas: [
      {
        linha: { id: 90001, letreiro: '875A-10', sentido: 1, origem: 'AEROPORTO', destino: 'PERDIZES' },
        chegadas: [
          {
            prefixo: '9000101',
            acessivel: true,
            latitude: 0,
            longitude: 0,
            atualizadoEm: '',
            chegadaPrevista: '08:07',
            minutos,
          },
        ],
      },
    ],
  }));
});
afterAll(async () => {
  receptor.close();
  telegram.close();
  await t.fechar();
});
beforeEach(async () => {
  await limpar(t.ctx);
  recebidos = [];
  enviadas.length = 0;
  status = 200;
  bloqueado = false;
  minutos = 7;
});

const terca = instanteLocal('2026-12-22', 8);
const pedido = (extra: object = {}) => ({
  linhaId: 90001,
  paradaId: PARADA,
  minutos: 10,
  dias: [1, 2, 3, 4, 5],
  horaInicio: '07:00',
  horaFim: '09:00',
  canal: { tipo: 'webhook', url },
  ...extra,
});
const criar = async (corpo: object) => {
  const r = await t.app.inject({ method: 'POST', url: '/alertas', payload: corpo });
  return { status: r.statusCode, corpo: r.json() };
};
const com = (chave: string) => ({ authorization: `Bearer ${chave}` });
/** O que o worker faz a cada rodada, sem a fila. */
const rodada = async (agora = terca, ultima = false) => {
  const r = [];
  for (const id of await t.ctx.alertas.avaliar(agora))
    r.push(await t.ctx.alertas.enviar(id, ultima).catch(() => 'repetir'));
  return r;
};

describe('cadastro', () => {
  it('cria, consulta e apaga com a chave', async () => {
    const { status, corpo } = await criar(pedido());
    expect(status).toBe(201);
    const { id, chave } = corpo.dados;
    expect(corpo.dados).toMatchObject({ ativo: true, canal: 'webhook', vincularEm: null });
    const ver = (headers = {}) => t.app.inject({ url: `/alertas/${id}`, headers });
    expect((await ver()).statusCode).toBe(401);
    expect((await ver(com('x'.repeat(43)))).statusCode).toBe(404);
    const ok = await ver(com(chave));
    expect(ok.statusCode).toBe(200);
    for (const s of [chave, corpo.dados.segredo, 'chaveHash', url]) expect(ok.body).not.toContain(s);
    const apagar = await t.app.inject({ method: 'DELETE', url: `/alertas/${id}`, headers: com(chave) });
    expect(apagar.statusCode).toBe(204);
    expect((await ver(com(chave))).statusCode).toBe(404);
  });

  it('recusa parada fora da linha e campos inválidos', async () => {
    expect((await criar(pedido({ paradaId: 1 }))).status).toBe(400);
    expect((await criar(pedido({ linhaId: 5 }))).status).toBe(404);
    const r = await criar(pedido({ minutos: 0, dias: [], horaInicio: '25:00' }));
    expect(r.status).toBe(400);
    expect(r.corpo.erros.map((e: { campo: string }) => e.campo)).toEqual(['minutos', 'dias', 'horaInicio']);
  });
});

describe('disparo por webhook', () => {
  it('avisa uma vez por janela, com assinatura válida, e de novo na janela seguinte', async () => {
    const { corpo } = await criar(pedido());
    expect(await rodada()).toEqual(['enviado']);
    expect(await rodada()).toEqual([]);
    expect(await rodada(instanteLocal('2026-12-22', 8, 30))).toEqual([]);
    expect(recebidos).toHaveLength(1);

    const { headers, corpo: bruto } = recebidos[0]!;
    const esperado = createHmac('sha256', corpo.dados.segredo as string)
      .update(`${headers['x-busao-instante'] as string}.${bruto}`)
      .digest('hex');
    expect(headers['x-busao-assinatura']).toBe(`sha256=${esperado}`);
    expect(JSON.parse(bruto)).toMatchObject({
      id: headers['x-busao-id'],
      minutos: 7,
      linha: { letreiro: '875A-10' },
      parada: { id: PARADA },
    });
    expect(await rodada(instanteLocal('2026-12-23', 8))).toEqual(['enviado']);
  });

  it('não avisa com o ônibus longe nem fora da janela', async () => {
    await criar(pedido());
    minutos = 11;
    expect(await rodada()).toEqual([]);
    t.ctx.redis.flushdb().catch(() => {});
    minutos = 5;
    expect(await rodada(instanteLocal('2026-12-22', 10))).toEqual([]);
  });

  it('duas avaliações ao mesmo tempo reservam um aviso só', async () => {
    await criar(pedido());
    const [a, b] = await Promise.all([t.ctx.alertas.avaliar(terca), t.ctx.alertas.avaliar(terca)]);
    expect(new Set([...a, ...b]).size).toBe(1);
  });

  it('erro 500 fica pendente para repetir; erro 410 encerra', async () => {
    await criar(pedido());
    status = 500;
    expect(await rodada()).toEqual(['repetir']);
    status = 200;
    expect(await rodada()).toEqual(['enviado']); // o pendente volta sozinho na rodada seguinte
    await limpar(t.ctx);
    await criar(pedido());
    status = 410;
    expect(await rodada()).toEqual(['falhou']);
    expect(await rodada()).toEqual([]);
  });
});

describe('Telegram', () => {
  it('ativa pelo link, avisa e apaga com /parar', async () => {
    const { corpo } = await criar(pedido({ canal: { tipo: 'telegram' } }));
    expect(corpo.dados.ativo).toBe(false);
    expect(corpo.dados.vincularEm).toMatch(/^https:\/\/t\.me\/BusaoTesteBot\?start=[\w-]{22}$/);
    expect(await rodada()).toEqual([]);

    const codigo = new URL(corpo.dados.vincularEm as string).searchParams.get('start')!;
    expect(await t.ctx.alertas.responderMensagem('42', `/start ${codigo}`)).toContain('Alerta ativado');
    expect(await t.ctx.alertas.responderMensagem('99', `/start ${codigo}`)).toContain('já foi usado');
    expect(await rodada()).toEqual(['enviado']);
    expect(enviadas).toEqual([
      { chat_id: '42', text: expect.stringContaining('875A-10 (PERDIZES) a 7 min') as string },
    ]);
    expect(await t.ctx.alertas.responderMensagem('42', '/parar')).toContain('1 alerta(s)');
    expect(await t.ctx.alertas.responderMensagem('42', 'oi')).toContain('Abra o link');
  });

  it('desativa o alerta de quem bloqueou o bot', async () => {
    const { corpo } = await criar(pedido({ canal: { tipo: 'telegram' } }));
    const codigo = new URL(corpo.dados.vincularEm as string).searchParams.get('start')!;
    await t.ctx.alertas.responderMensagem('42', `/start ${codigo}`);
    bloqueado = true;
    expect(await rodada()).toEqual(['falhou']);
    const r = await t.app.inject({
      url: `/alertas/${corpo.dados.id}`,
      headers: com(corpo.dados.chave as string),
    });
    expect(r.json().dados.ativo).toBe(false);
  });
});
