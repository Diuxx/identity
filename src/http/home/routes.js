import { readFileSync } from 'node:fs';
import { googleStartUrl } from '../google-start.js';
import { sendIcon } from '../icon.js';
import { readPage } from '../layout/page.js';

const assets = [
  { route: '/home/home.css', filename: 'home.css', contentType: 'text/css; charset=utf-8' },
  { route: '/home/home.js', filename: 'home.js', contentType: 'text/javascript; charset=utf-8' }
].map(asset => ({
  ...asset,
  content: readFileSync(new URL(asset.filename, import.meta.url))
}));

function publicApplication(app) {
  return {
    id: app.id,
    name: app.name,
    description: app.description,
    color: app.color,
    url: app.origins[0],
    // updatedAt change l'adresse à chaque modification, donc l'icône mise en cache.
    iconUrl: app.hasIcon ? `/api/public/applications/${app.id}/icon?v=${app.updatedAt}` : null,
    requiresDrive: app.requiresDrive,
    multiple: app.multiple
  };
}

export function registerHomeRoutes(app, { repo, clientAppRegistry, publicBaseUrl }) {
  const page = readPage(new URL('index.html', import.meta.url), { currentPath: '/' });
  app.get('/', (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .type('text/html; charset=utf-8')
    .send(page));

  for (const asset of assets) {
    app.get(asset.route, (_request, reply) => reply
      .header('Cache-Control', 'no-store')
      .type(asset.contentType)
      .send(asset.content));
  }

  app.get('/login', (_request, reply) => reply.redirect(googleStartUrl(publicBaseUrl, 'login', '/')));
  app.get('/login/drive', (_request, reply) => reply.redirect(googleStartUrl(publicBaseUrl, 'drive', '/')));

  app.get('/api/public/status', async (_request, reply) => {
    // Échoue si SQLite ne répond pas ; les compteurs sont réservés à /api/admin/status.
    repo.statistics.overview();
    return reply.header('Cache-Control', 'no-store').send({ status: 'ok', checks: { api: 'ok', sqlite: 'ok' } });
  });

  app.get('/api/public/applications', async (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .send({ applications: clientAppRegistry.listActive().map(publicApplication) }));

  app.get('/api/public/applications/:appId/icon', async (request, reply) => {
    const icon = clientAppRegistry.findIcon(request.params.appId);
    return sendIcon(reply, icon?.revokedAt === null ? icon : undefined);
  });
}
