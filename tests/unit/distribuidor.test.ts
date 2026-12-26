import { pino } from 'pino';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Distribuidor, type Assinante } from '../../src/realtime/distribuidor.js';
import { ErroSptrans } from '../../src/shared/erros.js';

const log = pino({ level: 'silent' });
const lido = () => ({
  valor: { horarioConsulta: '10:00', veiculos: [] },
  em: new Date().toISOString(),
  desatualizado: false,
});
const assinante = () => {
  const quadros: string[] = [];
  const encerrar = vi.fn();
  const a: Assinante = { enviar: (q) => void quadros.push(q), encerrar };
  return Object.assign(a, { quadros, encerrou: encerrar });
};
let d: Distribuidor;
const criar = (buscar: ConstructorParameters<typeof Distribuidor>[0]) =>
  (d = new Distribuidor(buscar, { intervaloMs: 1000, simulado: true, batimentoMs: 5000 }, log));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  d.encerrar();
  vi.useRealTimers();
});

it('faz uma consulta por linha, para qualquer número de assinantes', async () => {
  const buscar = vi.fn(async (_id: number) => lido());
  criar(buscar);
  const todos = Array.from({ length: 100 }, assinante);
  todos.forEach((a) => d.assinar(1, a));
  await vi.advanceTimersByTimeAsync(0);
  expect(buscar).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3100);
  expect(buscar).toHaveBeenCalledTimes(4);
  expect(todos.every((a) => a.quadros.length === 4)).toBe(true);
  expect(d.estado).toEqual({ linhas: 1, assinantes: 100 });
});

it('quem chega depois recebe a última posição na hora', async () => {
  criar(async () => lido());
  d.assinar(1, assinante());
  await vi.advanceTimersByTimeAsync(10);
  const novo = assinante();
  d.assinar(1, novo);
  expect(novo.quadros[0]).toMatch(/^id: .+\nevent: posicoes\ndata: \{"dados"/);
});

it('para de consultar quando o último sai, e recomeça se alguém volta', async () => {
  const buscar = vi.fn(async (_id: number) => lido());
  criar(buscar);
  const [sairA, sairB] = [d.assinar(1, assinante()), d.assinar(1, assinante())];
  await vi.advanceTimersByTimeAsync(0);
  sairA();
  sairA(); // cancelar duas vezes não pode derrubar os outros
  await vi.advanceTimersByTimeAsync(1100);
  expect(buscar).toHaveBeenCalledTimes(2);
  sairB();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(buscar).toHaveBeenCalledTimes(2);
  expect(d.estado).toEqual({ linhas: 0, assinantes: 0 });
  d.assinar(1, assinante());
  await vi.advanceTimersByTimeAsync(0);
  expect(buscar).toHaveBeenCalledTimes(3);
});

it('sair durante uma consulta não deixa o canal vivo', async () => {
  let soltar!: () => void;
  const buscar = vi.fn(
    (_id: number) => new Promise<ReturnType<typeof lido>>((r) => (soltar = () => r(lido()))),
  );
  criar(buscar);
  d.assinar(1, assinante())();
  soltar();
  await vi.advanceTimersByTimeAsync(5000);
  expect(buscar).toHaveBeenCalledTimes(1);
});

it('avisa sobre a falha e continua tentando', async () => {
  let falhar = true;
  criar(async () => {
    if (falhar) throw new ErroSptrans('fora do ar', 'rede');
    return lido();
  });
  const a = assinante();
  d.assinar(1, a);
  await vi.advanceTimersByTimeAsync(0);
  expect(a.quadros[0]).toContain('event: erro\ndata: {"detalhe":"fora do ar"}');
  falhar = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(a.quadros[1]).toContain('event: posicoes');
});

it('mantém a conexão viva e encerra os assinantes no desligamento', async () => {
  criar(async () => ({ ...lido(), em: '2026-01-01T00:00:00.000Z', desatualizado: true }));
  const a = assinante();
  d.assinar(1, a);
  await vi.advanceTimersByTimeAsync(5000);
  expect(a.quadros).toContain(': batimento\n\n');
  // Mesmo conteúdo não é reenviado.
  expect(a.quadros.filter((q) => q.includes('posicoes'))).toHaveLength(1);
  d.encerrar();
  expect(a.encerrou).toHaveBeenCalledOnce();
});
