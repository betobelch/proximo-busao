import { describe, expect, it } from 'vitest';
import { lerConfig } from '../../src/config/index.js';
import { distanciaAoSegmento, distanciaM } from '../../src/shared/geo.js';
import { horaLocal, instanteLocal, minutosEntre, somarDias } from '../../src/shared/tempo.js';

const base = { DATABASE_URL: 'postgres://a:b@c/d', REDIS_URL: 'redis://c' };

describe('configuração', () => {
  it('aceita o modo demo sem token e aplica os padrões', () => {
    expect(lerConfig({ ...base, MODO_DEMO: 'true', SPTRANS_TOKEN: '' })).toMatchObject({
      PORTA: 3400,
      INTERVALO_MINIMO_S: 30,
    });
  });
  it('explica todas as variáveis com problema de uma vez', () => {
    expect(() => lerConfig({ REDIS_URL: 'redis://c' })).toThrow(/DATABASE_URL/);
    expect(() => lerConfig(base)).toThrow(/SPTRANS_TOKEN: obrigatório/);
    expect(() => lerConfig({ ...base, SPTRANS_TOKEN: 'x', INTERVALO_MINIMO_S: '5' })).toThrow(/15 segundos/);
  });
  it('não mostra o valor recebido', () => {
    expect(() => lerConfig({ ...base, DATABASE_URL: 'segredo' })).not.toThrow(/segredo/);
  });
  it('não aceita webhook em rede local em produção', () => {
    const env = { ...base, MODO_DEMO: 'true', NODE_ENV: 'production', WEBHOOK_PERMITIR_REDE_LOCAL: 'true' };
    expect(() => lerConfig(env)).toThrow(/WEBHOOK_PERMITIR_REDE_LOCAL/);
  });
});

describe('tempo', () => {
  it('converte para São Paulo e volta', () => {
    const i = instanteLocal('2026-12-25', 1, 30);
    expect(i.toISOString()).toBe('2026-12-25T04:30:00.000Z');
    expect(horaLocal(i)).toMatchObject({ data: '2026-12-25', hora: 1, minuto: 30, diaSemana: 5 });
    // Horário de verão de 2018: UTC-2.
    expect(instanteLocal('2018-12-25', 12).toISOString()).toBe('2018-12-25T14:00:00.000Z');
  });
  it('soma dias e conta minutos atravessando a meia-noite', () => {
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(minutosEntre('23:50', '00:05')).toBe(15);
    expect(minutosEntre('10:05', '10:03')).toBe(0);
  });
});

describe('geografia', () => {
  const a = { latitude: -23.55, longitude: -46.63 };
  it('mede distâncias', () => {
    expect(distanciaM(a, { ...a, latitude: -23.56 })).toBeCloseTo(1112, 0);
    const s = distanciaAoSegmento(a, { ...a, longitude: -46.64 }, { ...a, longitude: -46.62 });
    expect(s.metros).toBeCloseTo(0, 3);
    expect(s.fracao).toBeCloseTo(0.5, 3);
    expect(distanciaAoSegmento(a, a, a).metros).toBe(0);
  });
});
