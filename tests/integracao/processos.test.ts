import { fork } from 'node:child_process';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { montar, urls } from './apoio.js';

/** Sobe os três processos de verdade e pede o encerramento, como faria um orquestrador. */
it('API e workers sobem e encerram sem erro', async () => {
  const t = await montar();
  await t.fechar();
  const processos = [
    ['src/server.ts', 'Server listening'],
    ['src/workers/historico.ts', 'worker de histórico no ar'],
    ['src/workers/alertas.ts', 'worker de alertas no ar'],
  ] as const;
  await Promise.all(
    processos.map(async ([arquivo, pronto], i) => {
      const p = fork(arquivo, {
        execArgv: ['--import', 'tsx'],
        silent: true,
        env: {
          ...process.env,
          NODE_ENV: 'development',
          MODO_DEMO: 'true',
          LOG_NIVEL: 'info',
          PORTA: String(34_170 + i),
          LINHAS_MONITORADAS: '90001',
          ...urls(),
        },
      });
      let saida = '';
      const juntar = (d: Buffer) => (saida += d.toString());
      p.stdout!.on('data', juntar);
      p.stderr!.on('data', juntar);
      const fim = once(p, 'exit');
      while (!saida.includes(pronto)) {
        if (p.exitCode !== null) throw new Error(`${arquivo} saiu antes da hora:\n${saida}`);
        await Promise.race([once(p.stdout!, 'data'), fim]);
      }
      p.send('encerrar');
      expect((await fim)[0], saida).toBe(0);
      expect(saida).toContain('encerrado');
      expect(saida).not.toContain('"level":50');
    }),
  );
}, 40_000);
