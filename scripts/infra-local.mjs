// PostgreSQL e Redis sem Docker, nas mesmas portas do docker-compose.yml.
// Alternativa para máquinas sem virtualização. Precisa de um redis-server no PATH ou em REDIS_SERVER.
// Fica em primeiro plano; Ctrl+C para os dois.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const pasta = path.resolve(import.meta.dirname, '../.data/pg');
const pg = new EmbeddedPostgres({
  databaseDir: pasta,
  user: 'busao',
  password: 'busao',
  port: 5436,
  persistent: true,
  onLog: () => {},
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});
if (!fs.existsSync(path.join(pasta, 'PG_VERSION'))) await pg.initialise();
await pg.start();
for (const nome of ['busao', 'busao_teste']) await pg.createDatabase(nome).catch(() => {});

const args = ['--port', '6383', '--bind', '127.0.0.1', '--save', '', '--maxmemory-policy', 'noeviction'];
const redis = spawn(process.env.REDIS_SERVER ?? 'redis-server', args, { stdio: 'ignore' });
redis.on('error', (e) => console.error(`redis-server não iniciou: ${e.message}`));
console.log('Infra pronta: postgres 5436, redis 6383');

let parando = false;
async function parar() {
  if (parando) return;
  parando = true;
  redis.kill();
  await pg.stop();
  process.exit(0);
}
process.on('SIGINT', parar);
process.on('SIGTERM', parar);
