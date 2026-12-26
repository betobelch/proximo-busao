import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    maxWorkers: 3,
    projects: [
      { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      {
        test: {
          name: 'integracao',
          include: ['tests/integracao/**/*.test.ts'],
          globalSetup: 'tests/integracao/infra.ts',
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      // Cache, sessão e rotas são exercitados com Redis e PostgreSQL reais: a medida soma os dois projetos.
      include: ['src/**/*.ts'],
      // Pontos de entrada: rodam em processos à parte, em tests/integracao/processos.test.ts.
      exclude: ['src/server.ts', 'src/workers/**', 'src/db/migrar.ts', 'src/shared/encerramento.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
    },
  },
});
