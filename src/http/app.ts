import { randomUUID } from 'node:crypto';
import path from 'node:path';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import estaticos from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { LogController, type FastifyBaseLogger } from 'fastify';
import {
  createJsonSchemaTransform,
  createJsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Contexto } from '../contexto.js';
import { rotasAlertas } from '../modules/alertas/rotas.js';
import { rotasHistorico } from '../modules/historico/rotas.js';
import { rotasLinhas } from '../modules/linhas/rotas.js';
import { rotasParadas } from '../modules/paradas/rotas.js';
import { rotasSaude } from '../modules/saude/rotas.js';
import { rotasAoVivo } from '../realtime/rotas.js';
import { encerrarConexoesSemUso } from './conexoes.js';
import { registrarProblemas } from './problemas.js';

const RAIZ = path.resolve(import.meta.dirname, '../..');

export async function criarApp(ctx: Contexto) {
  const { config } = ctx;
  const loggerInstance: FastifyBaseLogger = ctx.log;
  const app = Fastify({
    loggerInstance,
    trustProxy: config.CONFIAR_NO_PROXY,
    bodyLimit: 16 * 1024,
    logController: new LogController({ requestIdLogLabel: 'requisicaoId' }),
    genReqId: (req) => {
      const recebido = req.headers['x-request-id'];
      // Só aceita um ID de fora se ele não puder sujar o log.
      return typeof recebido === 'string' && /^[\w-]{8,64}$/.test(recebido) ? recebido : randomUUID();
    },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registrarProblemas(app);
  encerrarConexoesSemUso(app);
  app.addHook('onRequest', async (req, res) => void res.header('x-request-id', req.id));

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org'],
        // O Leaflet posiciona os elementos do mapa com estilos embutidos.
        styleSrc: ["'self'", "'unsafe-inline'"],
        upgradeInsecureRequests: null,
      },
    },
    // O servidor de mapas do OpenStreetMap recusa pedidos sem Referer.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
  await app.register(cors, {
    origin: config.CORS_ORIGENS.includes('*') ? '*' : config.CORS_ORIGENS,
    methods: ['GET', 'POST', 'DELETE'],
    exposedHeaders: ['x-request-id', 'retry-after'],
  });
  await app.register(rateLimit, {
    max: config.LIMITE_REQUISICOES_POR_MINUTO,
    timeWindow: 60_000,
    redis: ctx.redis,
    nameSpace: 'busao:limite:',
    skipOnError: true,
    allowList: (req) => req.url.startsWith('/web/') || req.url.startsWith('/vendor/'),
    errorResponseBuilder: (_req, info) =>
      Object.assign(
        new Error(`Limite de ${info.max} requisições por minuto. Tente de novo em ${info.after}.`),
        {
          statusCode: 429,
        },
      ),
  });
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Próximo Busão',
        version: '1.0.0',
        license: { name: 'MIT' },
        description:
          'Ônibus de São Paulo em tempo real, sobre a API Olho Vivo da SPTrans. Projeto independente, ' +
          'sem vínculo com a SPTrans. Com `meta.simulado: true`, os ônibus são fictícios.',
      },
      components: { securitySchemes: { chaveDoAlerta: { type: 'http', scheme: 'bearer' } } },
      tags: [
        { name: 'Linhas' },
        { name: 'Paradas' },
        { name: 'Tempo real' },
        { name: 'Histórico' },
        { name: 'Alertas' },
        { name: 'Operação' },
      ],
    },
    transform: createJsonSchemaTransform({}),
    transformObject: createJsonSchemaTransformObject({}),
  });
  await app.register(swaggerUi, { routePrefix: '/docs', uiConfig: { docExpansion: 'list' } });

  await app.register(rotasSaude, { ctx });
  await app.register(rotasLinhas, { ctx });
  await app.register(rotasParadas, { ctx });
  await app.register(rotasAoVivo, { ctx });
  await app.register(rotasHistorico, { ctx });
  await app.register(rotasAlertas, { ctx });

  await app.register(estaticos, {
    root: path.join(RAIZ, 'web'),
    prefix: '/web/',
    maxAge: config.NODE_ENV === 'production' ? '1h' : 0,
  });
  await app.register(estaticos, {
    root: path.join(RAIZ, 'node_modules/leaflet/dist'),
    prefix: '/vendor/leaflet/',
    decorateReply: false,
    maxAge: '7d',
  });
  app.get('/', { schema: { hide: true } }, (_req, res) => res.sendFile('index.html'));

  return app;
}
