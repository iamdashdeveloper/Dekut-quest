import Fastify from 'fastify';
import cors from '@fastify/cors';
import { env } from './config.js';
import { assertDatabase, pool } from './db.js';
import { inspectSchema } from './schema.js';
import { registerRoutes } from './routes.js';

const app = Fastify({ logger: true });

// Never leak connection details or stack traces to clients.
app.setErrorHandler((err, req, reply) => {
  req.log.error(err);
  const status = (err as { statusCode?: number }).statusCode ?? 500;
  reply.code(status >= 400 && status < 600 ? status : 500).send({ error: 'Internal server error' });
});

app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'Not found' }));

async function main(): Promise<void> {
  await app.register(cors, { origin: env.corsOrigin });

  await assertDatabase();
  const layers = await inspectSchema(pool);
  console.log(`[schema] discovered ${layers.size} spatial layers:`);
  for (const l of layers.values()) {
    console.log(`  - ${l.layer} (${l.geomType}, srid ${l.srid}, ${l.count} features, pk=${l.pk ?? 'none'}, nameCol=${l.nameCol ?? 'none'})`);
  }

  await registerRoutes(app, { layers });
  await app.listen({ port: env.port, host: env.host });
  console.log(`[api] listening on http://localhost:${env.port}`);
}

const shutdown = async (): Promise<void> => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
