import { expect, it } from 'vitest';
import { Disjuntor } from '../../src/clients/disjuntor.js';

const falha = () => Promise.reject(new Error('x'));

it('abre após falhas seguidas, testa com uma chamada e fecha no sucesso', async () => {
  let agora = 0;
  const d = new Disjuntor({ falhasParaAbrir: 2, esperaMs: 100, agora: () => agora });
  await expect(d.executar(falha)).rejects.toThrow('x');
  expect(d.estado).toBe('fechado');
  await expect(d.executar(falha)).rejects.toThrow('x');
  expect(d.estado).toBe('aberto');
  agora = 100;
  expect(d.estado).toBe('meio-aberto');
  let soltar!: (v: string) => void;
  const teste = d.executar(() => new Promise<string>((r) => (soltar = r)));
  await expect(d.executar(async () => 'outra')).rejects.toMatchObject({ motivo: 'disjuntor' });
  soltar('ok');
  await expect(teste).resolves.toBe('ok');
  expect(d.estado).toBe('fechado');
});

it('volta a abrir se o teste falhar', async () => {
  let agora = 0;
  const d = new Disjuntor({ falhasParaAbrir: 1, esperaMs: 100, agora: () => agora });
  await expect(d.executar(falha)).rejects.toThrow();
  agora = 150;
  await expect(d.executar(falha)).rejects.toThrow('x');
  expect(d.estado).toBe('aberto');
});

it('um sucesso zera a contagem de falhas', async () => {
  const d = new Disjuntor({ falhasParaAbrir: 2, esperaMs: 100 });
  await expect(d.executar(falha)).rejects.toThrow();
  await d.executar(async () => 1);
  await expect(d.executar(falha)).rejects.toThrow();
  expect(d.estado).toBe('fechado');
});
