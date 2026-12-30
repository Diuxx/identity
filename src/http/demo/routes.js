import { readFileSync } from 'node:fs';
import { googleStartUrl } from '../google-start.js';
import { readPage } from '../layout/page.js';

// Les ressources sont préchargées pour éviter des lectures disque par requête.
const assets = [
  { path: '/demo/demo.css', file: 'demo.css', contentType: 'text/css; charset=utf-8' },
  { path: '/demo/demo.js', file: 'demo.js', contentType: 'text/javascript; charset=utf-8' }
].map(asset => ({
  ...asset,
  content: readFileSync(new URL(asset.file, import.meta.url))
}));

/** Réservée à l'administrateur, y compris côté serveur. La connexion reste ouverte pour pouvoir s'identifier. */
export function registerDemoRoutes(app, { publicBaseUrl, requireAdminPage }) {
  app.get('/demo/login', (_request, reply) => reply.redirect(googleStartUrl(publicBaseUrl, 'login', '/demo')));
  app.get('/demo/drive', { preHandler: requireAdminPage }, (_request, reply) =>
    reply.redirect(googleStartUrl(publicBaseUrl, 'drive', '/demo')));

  const page = readPage(new URL('index.html', import.meta.url), { currentPath: '/demo' });
  app.get('/demo', { preHandler: requireAdminPage }, (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .type('text/html; charset=utf-8')
    .send(page));

  for (const asset of assets) {
    app.get(asset.path, (_request, reply) => reply
      .header('Cache-Control', 'no-store')
      .type(asset.contentType)
      .send(asset.content));
  }
  app.get('/demo/', (_request, reply) => reply.redirect('/demo'));
}
