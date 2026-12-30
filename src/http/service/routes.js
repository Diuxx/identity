import { readFileSync } from 'node:fs';
import { readPage } from '../layout/page.js';

const page = readPage(new URL('index.html', import.meta.url), { currentPath: '/admin/service' });
const script = readFileSync(new URL('service.js', import.meta.url));

/** Page et statistiques réservées à l'administrateur ; /health reste public pour la supervision. */
export function registerServiceRoutes(app, { repo, clientApps, requireAdminPage, requireAdminRead }) {
  app.get('/admin/service', { preHandler: requireAdminPage }, (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .type('text/html; charset=utf-8')
    .send(page));

  app.get('/admin/service.js', (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .type('text/javascript; charset=utf-8')
    .send(script));

  app.get('/api/admin/status', async (request, reply) => {
    requireAdminRead(request);
    return reply.header('Cache-Control', 'no-store').send({
      status: 'ok',
      checks: { api: 'ok', sqlite: 'ok' },
      statistics: { ...repo.statistics.overview(), registeredApplications: clientApps.apps.size - 1 }
    });
  });
}
