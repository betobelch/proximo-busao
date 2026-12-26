import { HttpResponse } from 'msw';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SessaoEmMemoria } from '../../src/clients/sessao.js';
import { TransporteHttp, type OpcoesHttp } from '../../src/clients/transporte-http.js';
import { criarSptransFalsa, TOKEN_FALSO, URL_FALSA } from '../apoio/sptrans-falsa.js';

const falsa = criarSptransFalsa();
const { estado } = falsa;
beforeAll(() => falsa.servidor.listen({ onUnhandledFrame: 'error' }));
afterAll(() => falsa.servidor.close());
beforeEach(() => {
  falsa.reiniciar();
  estado.respostas['/Linha/Buscar'] = [{ ok: 1 }];
});

const criar = (op: Partial<OpcoesHttp> = {}, sessao = new SessaoEmMemoria()) =>
  new TransporteHttp(
    { url: URL_FALSA, token: TOKEN_FALSO, tempoLimiteMs: 1000, esperaBaseMs: 1, ...op },
    sessao,
    pino({ level: 'silent' }),
  );
const buscar = (t: TransporteHttp) => t.get('/Linha/Buscar', { termosBusca: 'x' });
const erro500 = () => new HttpResponse(null, { status: 500 });

describe('sessão', () => {
  it('faz um login só para várias requisições simultâneas', async () => {
    const t = criar();
    await Promise.all(Array.from({ length: 20 }, () => buscar(t)));
    expect(estado.logins).toBe(1);
    expect(t.estado()).toMatchObject({ sessao: 'ativa', disjuntor: 'fechado' });
  });

  it('reautentica quando a sessão expira no meio do uso, e a requisição funciona', async () => {
    const t = criar();
    await buscar(t);
    falsa.expirarSessao();
    await expect(buscar(t)).resolves.toEqual([{ ok: 1 }]);
    expect(estado.logins).toBe(2);
  });

  it('renova uma vez só quando muitas requisições encontram a sessão expirada', async () => {
    const t = criar();
    await buscar(t);
    falsa.expirarSessao();
    await Promise.all(Array.from({ length: 10 }, () => buscar(t)));
    expect(estado.logins).toBe(2);
  });

  it('tenta de novo quando o login devolve false', async () => {
    estado.loginsRecusados = 1;
    await expect(buscar(criar())).resolves.toEqual([{ ok: 1 }]);
    expect(estado.logins).toBe(2);
  });

  it('usa a sessão que outro processo já renovou', async () => {
    const guarda = new SessaoEmMemoria();
    const [a, b] = [criar({}, guarda), criar({}, guarda)];
    await buscar(a);
    await buscar(b);
    expect(estado.logins).toBe(1);
  });

  it('com token errado, falha sem mostrar o token', async () => {
    const t = criar({ token: 'segredo-errado' });
    const e = await buscar(t).catch((x: unknown) => x as Error);
    expect(e).toMatchObject({ motivo: 'autenticacao', status: 502 });
    expect(JSON.stringify([(e as Error).message, (e as Error).stack])).not.toContain('segredo-errado');
    expect(t.estado().sessao).toBe('falhou');
  });
});

describe('falhas', () => {
  it('repete depois de um erro 500', async () => {
    const t = criar();
    estado.fila = [erro500, erro500];
    await expect(buscar(t)).resolves.toEqual([{ ok: 1 }]);
    expect(estado.consultas).toBe(3);
  });

  it('não repete um erro 404', async () => {
    estado.fila = [() => new HttpResponse(null, { status: 404 })];
    await expect(buscar(criar())).rejects.toMatchObject({ motivo: 'http' });
    expect(estado.consultas).toBe(1);
  });

  it('respeita o tempo limite', async () => {
    const lenta = () => new Promise<Response>((r) => setTimeout(() => r(HttpResponse.json([])), 300));
    estado.fila = [lenta, lenta, lenta];
    await expect(buscar(criar({ tempoLimiteMs: 50 }))).rejects.toMatchObject({
      motivo: 'tempo-esgotado',
      status: 504,
    });
  });

  it('acusa resposta que não é JSON', async () => {
    estado.fila = [() => new HttpResponse('<html>')];
    await expect(buscar(criar())).rejects.toMatchObject({ motivo: 'formato' });
  });

  it('abre o disjuntor e para de chamar a SPTrans', async () => {
    const t = criar({ tentativas: 1, disjuntor: { falhasParaAbrir: 2, esperaMs: 60_000 } });
    estado.fila = [erro500, erro500];
    await expect(buscar(t)).rejects.toMatchObject({ motivo: 'http' });
    await expect(buscar(t)).rejects.toMatchObject({ motivo: 'http' });
    await expect(buscar(t)).rejects.toMatchObject({ motivo: 'disjuntor', status: 503 });
    expect(estado.consultas).toBe(2);
    expect(t.estado().disjuntor).toBe('aberto');
  });
});
