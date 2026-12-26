import { describe, expect, it } from 'vitest';
import { ClienteOlhoVivo } from '../../src/clients/olho-vivo.js';
import type { EstadoTransporte } from '../../src/clients/tipos.js';

const cliente = (resposta: unknown) =>
  new ClienteOlhoVivo({ get: async () => resposta, estado: () => ({}) as EstadoTransporte });

describe('conversão dos campos da Olho Vivo', () => {
  const linha = { cl: 1273, lc: false, lt: '8000', tl: 10, tp: 'PCA.RAMOS', ts: 'TERMINAL LAPA' };

  it('linhas: letreiro completo, e origem e destino conforme o sentido', async () => {
    const r = await cliente([
      { ...linha, sl: 1 },
      { ...linha, cl: 34041, sl: 2 },
    ]).buscarLinhas('8000');
    expect(r).toEqual([
      {
        id: 1273,
        letreiro: '8000-10',
        sentido: 1,
        origem: 'PCA.RAMOS',
        destino: 'TERMINAL LAPA',
        circular: false,
      },
      {
        id: 34041,
        letreiro: '8000-10',
        sentido: 2,
        origem: 'TERMINAL LAPA',
        destino: 'PCA.RAMOS',
        circular: false,
      },
    ]);
  });

  it('paradas: py é latitude, px é longitude, e parada sem nome usa o endereço', async () => {
    const r = await cliente([
      { cp: 1, np: 'A', ed: 'R X', py: -23.5, px: -46.6 },
      { cp: 2, np: '', ed: 'R Y', py: -23.5, px: -46.6 },
      { cp: 3, np: null, ed: null, py: -23.5, px: -46.6 },
    ]).buscarParadas('x');
    expect(r[0]).toEqual({ id: 1, nome: 'A', endereco: 'R X', latitude: -23.5, longitude: -46.6 });
    expect(r.map((p) => p.nome)).toEqual(['A', 'R Y', 'Parada 3']);
  });

  it('veículos: aceita prefixo como número ou texto e normaliza a data', async () => {
    const v = { a: true, ta: '2017-05-12T14:30:37Z', py: -23.5, px: -46.6 };
    const r = await cliente({
      hr: '9:30',
      vs: [
        { p: 11433, ...v },
        { p: '11434', ...v },
      ],
    }).veiculosDaLinha(1);
    expect(r.horarioConsulta).toBe('09:30');
    expect(r.veiculos.map((x) => x.prefixo)).toEqual(['11433', '11434']);
    expect(r.veiculos[0]).toMatchObject({ acessivel: true, atualizadoEm: '2017-05-12T14:30:37.000Z' });
  });

  it('previsão: calcula os minutos, atravessa a meia-noite e ordena', async () => {
    const v = { p: '1', a: false, ta: '2017-05-12T14:30:37Z', py: -23.5, px: -46.6 };
    const l = { c: '8000-10', cl: 1273, sl: 1, lt0: 'LAPA', lt1: 'RAMOS', qv: 2 };
    const r = await cliente({
      hr: '23:55',
      p: {
        cp: 1,
        np: 'A',
        py: -23.5,
        px: -46.6,
        l: [
          {
            ...l,
            vs: [
              { ...v, t: '00:10' },
              { ...v, t: '23:58' },
            ],
          },
        ],
      },
    }).previsaoDaParada(1);
    expect(r.linhas[0]!.linha).toMatchObject({ id: 1273, origem: 'RAMOS', destino: 'LAPA' });
    expect(r.linhas[0]!.chegadas.map((c) => c.minutos)).toEqual([3, 15]);
  });

  it('parada sem previsão devolve lista vazia', async () => {
    expect((await cliente({ hr: '10:00', p: null }).previsaoDaParada(1)).linhas).toEqual([]);
  });

  it('formato inesperado vira erro com o nome do campo', async () => {
    await expect(cliente([{ cl: 'abc' }]).buscarLinhas('x')).rejects.toMatchObject({
      motivo: 'formato',
      message: expect.stringContaining('0.cl') as string,
    });
  });
});
