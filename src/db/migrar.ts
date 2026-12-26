import { lerConfigOuSair } from '../config/index.js';
import { criarLog } from '../shared/log.js';
import { conectarBanco, migrar } from './index.js';

const config = lerConfigOuSair();
const log = criarLog(config, 'migrar');
const { db, pool } = conectarBanco(config.DATABASE_URL, log);
try {
  await migrar(db);
  log.info('migrações aplicadas');
} finally {
  await pool.end();
}
