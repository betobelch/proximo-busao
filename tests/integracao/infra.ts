import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    bancoUrl: string;
    redisUrl: string;
  }
}

/**
 * PostgreSQL e Redis reais, em contêineres descartáveis.
 * Sem Docker, aponte TESTE_DATABASE_URL e TESTE_REDIS_URL para bancos de teste: eles são apagados.
 */
export default async function (projeto: TestProject) {
  const { TESTE_DATABASE_URL: banco, TESTE_REDIS_URL: redis } = process.env;
  if (banco && redis) {
    projeto.provide('bancoUrl', banco);
    projeto.provide('redisUrl', redis);
    return;
  }
  const { GenericContainer, Wait } = await import('testcontainers');
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const [pg, rd] = await Promise.all([
    new PostgreSqlContainer('postgres:18-alpine').start(),
    new GenericContainer('redis:8-alpine')
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
  ]);
  projeto.provide('bancoUrl', pg.getConnectionUri());
  projeto.provide('redisUrl', `redis://${rd.getHost()}:${rd.getMappedPort(6379)}`);
  return () => Promise.all([pg.stop(), rd.stop()]);
}
