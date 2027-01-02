import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { createRepositories } from '../src/db/repositories.js';
import { createGoogleDrive } from '../src/drive/google-drive.js';
import { createBinaryService, chunkSize } from '../src/sync/binary-service.js';
import { createApp } from '../src/http/app.js';

const content = Buffer.concat([Buffer.alloc(chunkSize, 0xab), Buffer.from([255, 0, 49])]);
const digest = createHash('sha256').update(content).digest('hex');
const base = '/api/sync/learn/blobs';
const item = base + '/' + digest;
const name = `nicolabz.learn.${digest}.bin`;
const metadata = { id: 'opaque-id', name, size: String(content.length), sha256Checksum: digest };
const location = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=private';
const list = (...files) => Response.json({ files });
const started = () => new Response(null, { headers: { location } });
const partial = () => new Response(null, { status: 308, headers: { Range: 'bytes=0-' + (chunkSize - 1) } });

async function setup(t) {
  const config = loadConfig({
    PUBLIC_BASE_URL: 'http://localhost:3000', GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test',
    TOKEN_ENCRYPTION_KEY_BASE64: Buffer.alloc(32, 4).toString('base64'),
    BINARY_APP_IDS: 'learn',
    CLIENT_APPS_JSON: JSON.stringify([
      { id: 'learn', origins: ['https://learn.example.org'] },
      { id: 'legacy', origins: ['https://legacy.example.org'], multiple: true }
    ])
  });
  const database = openDatabase(':memory:', { importedClientApps: config.importedClientApps });
  const repo = createRepositories(database);
  for (const sub of ['first', 'second']) {
    const { id } = repo.users.upsert({ sub, email: sub + '@example.org', name: sub, picture: null });
    repo.sessions.create(sub, id, Date.now() + 600000);
    repo.drive.saveEncryptedToken(id, config.cipher.encrypt(sub));
  }
  const calls = [];
  const responses = [];
  const http = async (url, options) => {
    calls.push({ url, ...options });
    const response = responses.shift();
    if (!response) throw new Error('Simulated network loss');
    return response;
  };
  const google = { oauthClientForDrive: token => ({ getAccessToken: async () => ({ token }) }) };
  const drive = createGoogleDrive({ config, repo, google, http });
  const binary = createBinaryService({ drive: drive.binary, uploads: repo.uploads, cipher: config.cipher });
  const app = await createApp({ config, repo, drive, binary });
  t.after(async () => { await app.close(); database.close(); });
  function send(method, url, payload, headers) {
    return app.inject({ method, url, payload, headers: {
      origin: 'https://learn.example.org', cookie: 'nicolabz_sid=first', 'x-identity-user': '1',
      ...(method === 'PUT' ? { 'content-type': 'application/octet-stream' } : {}), ...headers
    } });
  }
  const begin = () => send('POST', item, { size: content.length });
  const put = offset => send('PUT', item + '?offset=' + offset, content.subarray(offset, offset + chunkSize));
  return { database, repo, config, send, calls, responses, begin, put };
}

test('Binary uploads resume from Drive after a lost response and deduplicate completed files', async t => {
  const { begin, put, calls, responses, database, config } = await setup(t);
  responses.push(list(), started(), null, partial(), Response.json(metadata), list(metadata));
  const result = await begin();
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(result.json().offset, 0);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.ok(!result.body.includes('private'));
  const row = database.prepare('SELECT * FROM binary_uploads').get();
  assert.equal(config.cipher.decrypt(row.url_encrypted), location);
  assert.deepEqual(JSON.parse(calls[1].body).parents, ['appDataFolder']);
  assert.equal((await put(0)).statusCode, 502);
  assert.deepEqual(calls[2].body, content.subarray(0, chunkSize));
  assert.equal(calls[2].redirect, 'manual');
  assert.equal((await begin()).json().offset, chunkSize);
  assert.equal(calls[3].headers['Content-Range'], 'bytes */' + content.length);
  assert.equal((await put(0)).statusCode, 409);
  assert.equal((await put(chunkSize)).json().complete, true);
  assert.equal(calls[4].headers['Content-Range'], `bytes ${chunkSize}-${content.length - 1}/${content.length}`);
  assert.equal(database.prepare('SELECT count(*) FROM binary_uploads').pluck().get(), 0);
  assert.equal((await begin()).json().complete, true);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('Listing, byte range download and deletion stay inside the app namespace', async t => {
  const { send, calls, responses } = await setup(t);
  const bytes = content.subarray(chunkSize);
  responses.push(list(metadata), list(metadata), new Response(bytes, { status: 206, headers: {
    'content-range': `bytes ${chunkSize}-${content.length - 1}/${content.length}`, 'content-length': '3'
  } }), list(metadata), new Response(null, { status: 204 }), list());
  assert.deepEqual((await send('GET', base)).json().files, [{ digest, size: content.length, verified: true }]);
  assert.match(new URL(calls[0].url).searchParams.get('q'), /name contains 'nicolabz\.learn\.'/);
  const download = await send('GET', item + '?offset=' + chunkSize);
  assert.equal(download.statusCode, 200);
  assert.deepEqual(download.rawPayload, bytes);
  assert.equal(calls[2].headers.Range, `bytes=${chunkSize}-${content.length - 1}`);
  assert.equal((await send('DELETE', item)).json().ok, true);
  assert.equal(calls[4].method, 'DELETE');
  assert.equal((await send('GET', item + '?offset=0')).statusCode, 404);
});

test('Binary operations enforce session, exact origin, account, app opt-in and payload limits', async t => {
  const { send, begin, calls, repo } = await setup(t);
  assert.equal((await send('GET', base, undefined, { cookie: '' })).statusCode, 401);
  assert.equal((await send('GET', base, undefined, { origin: 'https://legacy.example.org' })).statusCode, 403);
  assert.equal((await send('GET', '/api/sync/legacy/blobs', undefined, { origin: 'https://legacy.example.org' })).statusCode, 403);
  assert.equal((await send('DELETE', item, undefined, { cookie: 'nicolabz_sid=second' })).statusCode, 409);
  assert.equal((await send('POST', base + '/bad', { size: 5 })).statusCode, 400);
  assert.equal((await send('POST', item, { size: 0 })).statusCode, 400);
  assert.equal((await send('PUT', item + '?offset=0', content)).statusCode, 413);
  assert.equal((await send('PUT', item + '?offset=0', 'x', { 'content-type': 'text/plain' })).statusCode, 415);
  repo.drive.disconnect(1);
  assert.equal((await begin()).json().error.code, 'DRIVE_NOT_CONNECTED');
  assert.equal(calls.length, 0);
});

test('Expired sessions restart safely and corrupt content is never reported as complete', async t => {
  const { begin, put, responses, send, repo, database } = await setup(t);
  responses.push(list(), started(), new Response(null, { status: 404 }), list(), started(),
    partial(), Response.json({ ...metadata, sha256Checksum: 'b'.repeat(64) }), list(), started());
  await begin();
  assert.equal((await begin()).json().offset, 0);
  assert.equal((await send('PUT', item + '?offset=0', Buffer.alloc(4))).statusCode, 400);
  assert.equal((await put(0)).json().offset, chunkSize);
  assert.equal((await put(chunkSize)).json().error.code, 'BINARY_MISMATCH');
  await begin();
  repo.drive.disconnect(1);
  assert.equal(database.prepare('SELECT count(*) FROM binary_uploads').pluck().get(), 0);
});

test('Duplicate starts serialize, and upload locations stay on Google Drive', async t => {
  const { begin, calls, responses } = await setup(t);
  responses.push(list(), new Response(null, { headers: { location: 'https://example.org/?upload_id=wrong' } }),
    list(), started(), new Response(null, { status: 308 }));
  assert.equal((await begin()).statusCode, 502);
  const results = await Promise.all([begin(), begin()]);
  assert.deepEqual(results.map(r => r.json().offset), [0, 0]);
  assert.equal(calls.length, 5);
  assert.equal(calls.at(-1).method, 'PUT');
});

test('Migration from v4 preserves credentials and resumes only the matching unexpired upload on restart', t => {
  const directory = mkdtempSync(join(tmpdir(), 'identity-binary-'));
  const filename = join(directory, 'test.sqlite');
  const db = new Database(filename);
  for (const migration of ['001-initial', '002-client-apps', '003-export-tokens', '004-app-presentation']) {
    db.exec(readFileSync(new URL(`../src/db/migrations/${migration}.sql`, import.meta.url), 'utf8'));
  }
  db.pragma('user_version = 4');
  db.exec(`INSERT INTO users (google_sub,email,created_at,updated_at) VALUES ('user','user@example.org',1,1);
    INSERT INTO client_apps (id,requires_drive,multiple,created_at,updated_at) VALUES ('learn',0,0,1,1);
    INSERT INTO drive_credentials (user_id,refresh_token_encrypted,updated_at) VALUES (1,'credential',1)`);
  db.close();
  const key = { userId: 1, appId: 'learn', digest };
  const migrated = openDatabase(filename);
  const repo = createRepositories(migrated, () => 1000);
  assert.equal(repo.drive.getEncryptedToken(1), 'credential');
  repo.uploads.start(key, 'opaque', content.length);
  repo.uploads.advance(key, chunkSize);
  migrated.close();
  const reopened = openDatabase(filename);
  t.after(() => { reopened.close(); rmSync(directory, { recursive: true }); });
  const uploads = createRepositories(reopened, () => 2000).uploads;
  assert.equal(uploads.find(key).offset, chunkSize);
  assert.equal(uploads.find({ ...key, userId: 2 }), undefined);
  assert.equal(uploads.find({ ...key, appId: 'legacy' }), undefined);
  createRepositories(reopened, () => 8 * 86400000).prune();
  assert.equal(uploads.find(key), undefined);
});

test('Correct browser preflight succeeds and a truncated Drive range fails closed', async t => {
  const { send, responses } = await setup(t);
  const preflight = await send('OPTIONS', item, undefined, {
    cookie: '', 'access-control-request-method': 'PUT',
    'access-control-request-headers': 'content-type,x-identity-user'
  });
  assert.equal(preflight.statusCode, 204);
  assert.match(preflight.headers['access-control-allow-headers'], /X-Identity-User/i);
  responses.push(list(metadata), new Response(Buffer.from([0]), { status: 206, headers: {
    'content-range': `bytes ${chunkSize}-${content.length - 1}/${content.length}`
  } }));
  assert.equal((await send('GET', item + '?offset=' + chunkSize)).statusCode, 502);
});
