import { describe, expect, it } from 'vitest';
import type { ChegadaPrevista, PrevisaoDaParada } from '../../src/clients/index.js';
import { escolherOnibus, janelaAberta, textoDoAviso } from '../../src/modules/alertas/dominio.js';
import { EnviadorWebhook, ipPublico } from '../../src/modules/alertas/webhook.js';
import { instanteLocal } from '../../src/shared/tempo.js';

const sp = (data: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return instanteLocal(data, h, m);
};

describe('janela do alerta', () => {
  const util = { dias: [1, 2, 3, 4, 5], horaInicio: '07:00', horaFim: '09:00' };
  it('abre só nos dias e horários escolhidos, em horário de São Paulo', () => {
    expect(janelaAberta(util, sp('2026-12-22', '07:00'))).toBe('2026-12-22');
    expect(janelaAberta(util, sp('2026-12-22', '09:00'))).toBe('2026-12-22');
    expect(janelaAberta(util, sp('2026-12-22', '06:59'))).toBeNull();
    expect(janelaAberta(util, sp('2026-12-22', '09:01'))).toBeNull();
    expect(janelaAberta(util, sp('2026-12-26', '08:00'))).toBeNull(); // sábado
  });

  it('atravessa a meia-noite contando como a janela do dia em que começou', () => {
    const sexta = { dias: [5], horaInicio: '23:00', horaFim: '01:00' };
    expect(janelaAberta(sexta, sp('2026-12-25', '23:30'))).toBe('2026-12-25');
    expect(janelaAberta(sexta, sp('2026-12-26', '00:30'))).toBe('2026-12-25');
    expect(janelaAberta(sexta, sp('2026-12-26', '23:30'))).toBeNull();
    expect(janelaAberta(sexta, sp('2026-12-25', '00:30'))).toBeNull();
    expect(janelaAberta(sexta, sp('2026-12-26', '12:00'))).toBeNull();
  });
});

describe('escolha do ônibus', () => {
  const chegada = (prefixo: string, minutos: number) => ({ prefixo, minutos }) as ChegadaPrevista;
  const previsao: PrevisaoDaParada = {
    horarioConsulta: '08:00',
    parada: null,
    linhas: [
      {
        linha: { id: 1, letreiro: '875A-10', sentido: 1, origem: 'A', destino: 'B' },
        chegadas: [chegada('X', 12), chegada('Y', 6)],
      },
      { linha: { id: 2, letreiro: '875C-10', sentido: 1, origem: 'A', destino: 'B' }, chegadas: [] },
    ],
  };
  it('pega o mais próximo dentro do limite', () => {
    expect(escolherOnibus(previsao, 1, 10)?.chegada.prefixo).toBe('Y');
    expect(escolherOnibus(previsao, 1, 6)?.chegada.prefixo).toBe('Y');
    expect(escolherOnibus(previsao, 1, 5)).toBeNull();
    expect(escolherOnibus(previsao, 2, 60)).toBeNull();
    expect(escolherOnibus(previsao, 3, 60)).toBeNull();
  });

  it('escreve o aviso', () => {
    const aviso = {
      linha: { id: 1, letreiro: '875A-10', destino: 'PERDIZES' },
      parada: { id: 2, nome: 'PAULISTA' },
      prefixo: '1',
      minutos: 5,
      chegadaPrevista: '08:05',
    };
    expect(textoDoAviso(aviso)).toBe(
      'Ônibus 875A-10 (PERDIZES) a 5 min da parada PAULISTA. Previsão: 08:05.',
    );
    expect(textoDoAviso({ ...aviso, minutos: 0 })).toContain('chegando agora');
  });
});

describe('proteção do webhook contra acesso à rede interna', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.31.0.1',
    '192.168.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    'não é ip',
  ])('recusa %s', (ip) => expect(ipPublico(ip)).toBe(false));
  it.each(['8.8.8.8', '172.32.0.1', '2606:4700::1111'])('aceita %s', (ip) =>
    expect(ipPublico(ip)).toBe(true),
  );

  it.each([
    'http://exemplo.com/x',
    'https://127.0.0.1/x',
    'https://2130706433/x', // 127.0.0.1 em decimal
    'https://0x7f.1/x',
    'https://[::1]/x',
    'https://[::ffff:10.0.0.1]/x',
    'https://localhost/x',
    'https://redis.internal/x',
    'https://a:b@exemplo.com/x',
  ])('recusa a URL %s', (url) => expect(() => new EnviadorWebhook(false).validarUrl(url)).toThrow());

  it('confere o IP também na hora de conectar', async () => {
    // Um nome pode passar no cadastro e depois resolver para a rede interna.
    const w = new EnviadorWebhook(false);
    w.validarUrl = (u) => new URL(u);
    await expect(w.enviar('https://localhost:8443/x', 's', 'id', {} as never)).rejects.toMatchObject({
      name: 'EnvioRecusado',
      message: expect.stringContaining('rede interna') as string,
    });
  });
});
