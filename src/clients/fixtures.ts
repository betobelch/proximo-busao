import fs from 'node:fs';
import path from 'node:path';

export const PASTA_FIXTURES = path.resolve(import.meta.dirname, '../../fixtures/demo');

/** Lê os arquivos do modo demo. Fica fora do simulador para ele também rodar no navegador. */
export const lerFixtures = (pasta = PASTA_FIXTURES): unknown[] =>
  fs
    .readdirSync(pasta)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8')) as unknown);
