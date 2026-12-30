import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHomeRoutes } from '../src/http/home/routes.js';
import { registerServiceRoutes } from '../src/http/service/routes.js';
import { createRepositories } from '../src/db/repositories.js';

const APPS = [
  { id: 'pecule', name: 'Pécule', description: 'Votre budget.', color: 'peche', hasIcon: true, updatedAt: 12, revokedAt: null,
    origins: ['https://pecule.example.org', 'https://www.pecule.example.org'], requiresDrive: true, multiple: true },
  { id: 'batch', name: 'Batch', description: '', color: 'gris', hasIcon: false, updatedAt: 12, revokedAt: null,
    origins: ['https://batch.example.org'], requiresDrive: false, multiple: false }
];

function registerRoutes() {
  const routes = new Map();
  const app = { get(path, ...args) { routes.set(path, args.at(-1)); } };
  const repo = { statistics: { overview: () => ({ totalUsers: 12, activeUsers: 3, connectedDrives: 4 }) } };
  registerHomeRoutes(app, { repo, clientAppRegistry: { listActive: () => APPS }, publicBaseUrl: 'https://auth.example.org' });
  registerServiceRoutes(app, {
    repo, clientApps: { apps: new Map([['pecule'], ['batch'], ['demo']]) }, requireAdminPage() {}, requireAdminRead() {}
  });
  return routes;
}

function reply() {
  return {
    headers: {},
    header(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    type(value) { this.headers['content-type'] = value; return this; },
    send(value) { this.body = value; return this; }
  };
}

test('La page accueil est servie par Node et présente le service sans script inline', () => {
  const routes = registerRoutes();
  const page = routes.get('/')({}, reply());
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.match(page.headers['content-type'], /^text\/html/);
  const html = page.body.toString('utf8');
  assert.match(html, /Nicolabz Identity/);
  assert.match(html, /data-theme="light"/);
  assert.match(html, /data-theme-toggle/);
  assert.match(html, /\/theme\/theme\.css/);
  assert.match(html, /\/theme\/theme\.js/);
  assert.match(html, /Google Drive/);
  assert.match(html, /id="apps"/);
  assert.match(html, /href="\/login" data-signed-out hidden/);
  assert.match(html, /href="\/confidentialite"/);
  assert.doesNotMatch(html, /UTILISATEURS UNIQUES/i);
  assert.match(html, /src="\/home\/home\.js"/);
  assert.match(html, /href="\/home\/home\.css"/);
  assert.doesNotMatch(html, /<script(?![^>]*src=)[^>]*>/);

  for (const [path, expectedType] of [['/home/home.css', 'text/css'], ['/home/home.js', 'text/javascript']]) {
    const asset = routes.get(path)({}, reply());
    assert.match(asset.headers['content-type'], new RegExp(`^${expectedType}`));
    assert.ok(asset.body.length > 0);
  }
});

test('La liste des interfaces présente les routes fonctionnelles et leurs méthodes', () => {
  const html = registerRoutes().get('/admin/service')({}, reply()).body.toString('utf8');
  const endpoints = [...html.matchAll(/<div class="endpoint-row"><span class="method(?: write)?">(\w+)<\/span><code>([^<]+)<\/code>/g)]
    .map(([, method, path]) => `${method} ${path}`);
  assert.deepEqual(endpoints, [
    'GET /health', 'GET /api/public/status', 'GET /api/public/applications',
    'GET /api/public/applications/:appId/icon', 'GET /api/session', 'POST /api/logout', 'POST /api/drive/disconnect',
    'GET /login', 'GET /login/drive', 'GET /auth/google/start', 'GET /auth/google/callback',
    'GET /auth/drive/start', 'GET /auth/drive/callback',
    'GET /api/sync/:appId', 'PUT /api/sync/:appId',
    'GET /api/sync/:appId/files', 'GET /api/sync/:appId/files/:name',
    'PUT /api/sync/:appId/files/:name', 'PATCH /api/sync/:appId/files/:name',
    'DELETE /api/sync/:appId/files/:name?version=N',
    'GET /demo', 'GET /demo/login', 'GET /demo/drive',
    'POST /api/demo/text-file', 'GET /api/home/access', 'POST /api/home/applications/:appId/file-count',
    'GET /api/export/:appId',
    'GET /admin', 'GET /admin/login', 'GET /api/admin/status', 'GET /api/admin/users'
  ]);
  assert.match(html, /multiple: true/);
});

test('Les applications publiques exposent leur présentation et leur première origine', async () => {
  const response = await registerRoutes().get('/api/public/applications')({}, reply());
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.body, { applications: [
    { id: 'pecule', name: 'Pécule', description: 'Votre budget.', color: 'peche', url: 'https://pecule.example.org',
      iconUrl: '/api/public/applications/pecule/icon?v=12', requiresDrive: true, multiple: true },
    { id: 'batch', name: 'Batch', description: '', color: 'gris', url: 'https://batch.example.org',
      iconUrl: null, requiresDrive: false, multiple: false }
  ] });
});

test('Les compteurs agrégés sont absents du statut public et réservés au statut admin', async () => {
  const routes = registerRoutes();
  const health = { status: 'ok', checks: { api: 'ok', sqlite: 'ok' } };
  const publicStatus = await routes.get('/api/public/status')({}, reply());
  assert.equal(publicStatus.headers['cache-control'], 'no-store');
  assert.deepEqual(publicStatus.body, health);
  const adminStatus = await routes.get('/api/admin/status')({}, reply());
  assert.equal(adminStatus.headers['cache-control'], 'no-store');
  assert.deepEqual(adminStatus.body, { ...health,
    statistics: { totalUsers: 12, activeUsers: 3, connectedDrives: 4, registeredApplications: 2 } });
});

test('La connexion et la réautorisation de Drive reviennent sur l’accueil', () => {
  const routes = registerRoutes();
  for (const [route, start] of [['/login', '/auth/google/start'], ['/login/drive', '/auth/drive/start']]) {
    const url = new URL(routes.get(route)({}, { redirect: location => location }));
    assert.equal(url.origin + url.pathname, `https://auth.example.org${start}`);
    assert.equal(url.searchParams.get('return_to'), 'https://auth.example.org/');
  }
});

test('Le compteur SQLite compte les utilisateurs uniques et les sessions non expirées', () => {
  let readSql;
  let readParams;
  const db = {
    prepare(sql) {
      readSql = sql;
      return { get(params) { readParams = params; return { totalUsers: 8, activeUsers: 2, connectedDrives: 1 }; } };
    }
  };
  const repo = createRepositories(db, () => 123456);
  assert.deepEqual(repo.statistics.overview(), { totalUsers: 8, activeUsers: 2, connectedDrives: 1 });
  assert.match(readSql, /COUNT\(\*\) FROM users/);
  assert.match(readSql, /COUNT\(DISTINCT user_id\) FROM sessions WHERE expires_at > @now/);
  assert.match(readSql, /COUNT\(\*\) FROM drive_credentials/);
  assert.deepEqual(readParams, { now: 123456 });
});
