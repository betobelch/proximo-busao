import type { Socket } from 'node:net';
import type { FastifyInstance } from 'fastify';

/**
 * Navegadores abrem conexões por antecipação, sem mandar nada nelas. O Node não as considera
 * ociosas, e `server.close()` ficaria esperando. Aqui elas são encerradas no desligamento;
 * as que têm requisição em andamento terminam normalmente.
 */
export function encerrarConexoesSemUso(app: FastifyInstance) {
  const semUso = new Set<Socket>();
  app.server.on('connection', (s: Socket) => {
    semUso.add(s);
    s.once('close', () => semUso.delete(s));
  });
  app.server.prependListener('request', (req) => semUso.delete(req.socket));
  app.addHook('preClose', async () => {
    for (const s of semUso) s.destroy();
  });
}
