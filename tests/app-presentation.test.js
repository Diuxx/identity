import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { createRepositories } from '../src/db/repositories.js';
import { createGoogleDrive } from '../src/drive/google-drive.js';
import { createClientAppRegistry } from '../src/lib/client-app-registry.js';
import { createApp } from '../src/http/app.js';

const BASE_URL = 'https://auth.example.org';
const base64 = content => Buffer.from(content).toString('base64');
const SVG = '<?xml version="1.0"?>\n<!-- icône -->\n<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);

async function fixture(t) {
  const config = loadConfig({
    NODE_ENV: 'production', PUBLIC_BASE_URL: BASE_URL,
    GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'test-secret',
    TOKEN_ENCRYPTION_KEY_BASE64: Buffer.alloc(32, 7).toString('base64'), ADMIN_EMAILS: 'admin@example.org',
    CLIENT_APPS_JSON: '[{"id":"todo","origins":["https://todo.example.org"]}]'
  });
  const database = openDatabase(':memory:', { importedClientApps: config.importedClientApps });
  const repo = createRepositories(database);
  const users = {};
  for (const name of ['admin', 'member']) {
    users[name] = repo.users.upsert({ sub: name, email: `${name}@example.org`, name, picture: null });
    repo.sessions.create(`${name}-session`, users[name].id, Date.now() + 60_000);
  }
  const app = await createApp({ config, repo, auth: {}, google: {}, sync: {}, drive: {}, database,
    clientAppRegistry: createClientAppRegistry({ config, repo }) });
  t.after(async () => { await app.close(); database.close(); });
  const request = (method, url, { session = 'admin-session', payload } = {}) => app.inject({
    method, url, payload, headers: { origin: BASE_URL },
    cookies: session ? { '__Host-nicolabz_sid': session } : {}
  });
  const update = payload => request('PATCH', '/api/admin/applications/todo', { payload });
  const publicApps = async () => (await request('GET', '/api/public/applications', { session: null })).json().applications;
  return { config, repo, users, request, update, publicApps };
}

test('La présentation saisie par l’administrateur apparaît aussitôt sur l’accueil', async t => {
  const { request, update, publicApps } = await fixture(t);
  assert.equal((await publicApps())[0].name, 'Todo');
  const response = await update({ name: ' Mes tâches ', description: ' Une liste. ', color: 'bleu' });
  assert.equal(response.statusCode, 200);
  const [todo] = await publicApps();
  assert.deepEqual([todo.name, todo.description, todo.color, todo.iconUrl], ['Mes tâches', 'Une liste.', 'bleu', null]);

  await request('POST', '/api/admin/applications', { payload: {
    id: 'budget', origins: ['https://budget.example.org'], name: 'Budget', color: 'peche', icon: base64(SVG)
  } });
  const [budget] = await publicApps();
  assert.equal(budget.name, 'Budget');
  assert.equal((await request('GET', budget.iconUrl, { session: null })).statusCode, 200);
});

test('Un nom vide, une description trop longue ou une couleur inconnue est refusé', async t => {
  const { update, publicApps } = await fixture(t);
  const before = await publicApps();
  for (const payload of [{ name: ' ' }, { name: 'a'.repeat(41) }, { description: 'a'.repeat(121) }, { color: 'red' }]) {
    assert.equal((await update(payload)).json().error.code, 'VALIDATION_FAILED');
  }
  assert.deepEqual(await publicApps(), before);
});

test('L’icône est typée d’après son contenu, servie sans pouvoir s’exécuter, puis retirée', async t => {
  const { request, update, publicApps } = await fixture(t);
  for (const [content, type] of [[SVG, 'image/svg+xml'], [PNG, 'image/png'], [WEBP, 'image/webp']]) {
    assert.equal((await update({ icon: base64(content) })).json().application.hasIcon, true);
    const icon = await request('GET', (await publicApps())[0].iconUrl, { session: null });
    assert.equal(icon.headers['content-type'], type);
    assert.deepEqual(icon.rawPayload, Buffer.from(content));
    assert.match(icon.headers['content-security-policy'], /^default-src 'none';.*sandbox$/);
    assert.equal(icon.headers['x-content-type-options'], 'nosniff');
  }
  // Modifier un autre réglage conserve l'icône.
  assert.equal((await update({ name: 'Tâches' })).json().application.hasIcon, true);
  assert.equal((await update({ icon: null })).json().application.hasIcon, false);
  assert.equal((await request('GET', '/api/public/applications/todo/icon')).statusCode, 404);
});

test('Une icône d’un autre format ou trop lourde est refusée', async t => {
  const { update } = await fixture(t);
  assert.equal((await update({ icon: base64('<html><svg></svg></html>') })).json().error.code, 'INVALID_ICON');
  assert.equal((await update({ icon: base64('GIF89a') })).json().error.code, 'INVALID_ICON');
  const heavy = await update({ icon: Buffer.concat([PNG, Buffer.alloc(200 * 1024)]).toString('base64') });
  assert.equal(heavy.statusCode, 413);
  assert.equal(heavy.json().error.code, 'ICON_TOO_LARGE');
});

test('Une application révoquée disparaît de l’accueil, icône comprise', async t => {
  const { request, update, publicApps } = await fixture(t);
  await update({ icon: base64(PNG) });
  await update({ revoked: true });
  assert.deepEqual(await publicApps(), []);
  assert.equal((await request('GET', '/api/public/applications/todo/icon', { session: null })).statusCode, 404);
  assert.equal((await request('GET', '/api/admin/applications/todo/icon')).statusCode, 200);
  assert.equal((await request('GET', '/api/admin/applications/todo/icon', { session: 'member-session' })).statusCode, 403);
});

test('Service et Démo sont réservés à l’administrateur côté serveur', async t => {
  const { request } = await fixture(t);
  for (const url of ['/admin/service', '/demo', '/demo/drive']) {
    for (const session of [null, 'member-session']) {
      const response = await request('GET', url, { session });
      assert.equal(response.statusCode, 302);
      assert.equal(response.headers.location, '/');
    }
  }
  assert.equal((await request('GET', '/admin/service')).statusCode, 200);
  assert.equal((await request('GET', '/demo')).statusCode, 200);
  assert.equal((await request('GET', '/api/admin/status', { session: null })).statusCode, 401);
  assert.equal((await request('GET', '/api/admin/status', { session: 'member-session' })).statusCode, 403);
  assert.equal((await request('GET', '/api/admin/status')).json().statistics.totalUsers, 2);
  const file = { session: 'member-session', payload: { filename: 'test.txt', content: 'Bonjour' } };
  assert.equal((await request('POST', '/api/demo/text-file', file)).statusCode, 403);
});

test('La page confidentialité est publique et sans script inline', async t => {
  const { request } = await fixture(t);
  const page = await request('GET', '/confidentialite', { session: null });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /Vos données ne sont ni vendues/);
  assert.doesNotMatch(page.body, /<script(?![^>]*src=)[^>]*>/);
});

test('Les conditions d’utilisation sont publiques et sans script inline', async t => {
  const { request } = await fixture(t);
  const page = await request('GET', '/conditions', { session: null });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /<h1>Conditions d’utilisation<\/h1>/);
  assert.doesNotMatch(page.body, /<script(?![^>]*src=)[^>]*>/);
});

test('Un jeton Drive refusé par Google est signalé jusqu’à la prochaine autorisation', async t => {
  const { config, repo, users, request } = await fixture(t);
  const save = () => repo.drive.saveEncryptedToken(users.admin.id, config.cipher.encrypt('refresh'));
  const session = async () => (await request('GET', '/api/session')).json();
  save();
  assert.equal((await session()).driveReconnectRequired, false);
  const drive = createGoogleDrive({ config, repo, google: {
    oauthClientForDrive: () => ({ getAccessToken: async () => { throw new Error('invalid_grant'); } })
  } });
  await assert.rejects(drive.read(users.admin.id, 'todo'), { code: 'DRIVE_RECONNECT_REQUIRED' });
  assert.deepEqual([(await session()).driveConnected, (await session()).driveReconnectRequired], [true, true]);
  save();
  assert.equal((await session()).driveReconnectRequired, false);
});
