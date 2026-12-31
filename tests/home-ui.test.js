import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

class Element {
  constructor() {
    this.textContent = '';
    this.children = [];
    this.handlers = {};
    this.disabled = false;
    this.classList = { toggle() {} };
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, handler) { this.handlers[name] = handler; }
}

test('La page charge les options publiques puis mesure l’espace seulement au clic', async () => {
  const elements = new Map();
  const calls = [];
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
    createElement() { return new Element(); }
  };
  const exportLimits = { files: 200, bytes: 50 * 1024 * 1024 };
  const fetch = async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/admin/status') {
      return { ok: true, json: async () => ({
        status: 'ok', checks: { api: 'ok', sqlite: 'ok' },
        statistics: { totalUsers: 1, activeUsers: 1, connectedDrives: 1, registeredApplications: 2 }
      }) };
    }
    if (url === '/api/public/applications') {
      return { ok: true, json: async () => ({ applications: [
        { id: 'pecule', requiresDrive: true, multiple: true },
        { id: 'batch', requiresDrive: false, multiple: false },
        { id: 'path', requiresDrive: true, multiple: true },
        { id: 'vault', requiresDrive: true, multiple: true }
      ] }) };
    }
    if (url.includes('/pecule/')) {
      return { ok: true, json: async () => ({ appId: 'pecule', legacy: 1, named: 2, total: 3, bytes: 1.5 * 1024 * 1024, exportLimits }) };
    }
    if (url.includes('/path/')) {
      return { ok: true, json: async () => ({ appId: 'path', total: 160, bytes: 1024, exportLimits }) };
    }
    if (url.includes('/vault/')) {
      return { ok: true, json: async () => ({ appId: 'vault', total: 1, bytes: exportLimits.bytes + 1, exportLimits }) };
    }
    return { ok: false, json: async () => ({ error: { code: 'DRIVE_NOT_CONNECTED' } }) };
  };
  const script = readFileSync(new URL('../src/http/service/service.js', import.meta.url), 'utf8');
  runInNewContext(script, { document, fetch, Intl, Date });
  await new Promise(resolve => setImmediate(resolve));

  const rows = elements.get('#applications-list').children;
  assert.deepEqual(rows.map(row => row.children.map(child => child.textContent)), [
    ['pecule', 'Drive requis à la connexion', 'Multi-fichiers', 'Non mesuré', ''],
    ['batch', 'Drive facultatif', 'Fichier unique', 'Non mesuré', ''],
    ['path', 'Drive requis à la connexion', 'Multi-fichiers', 'Non mesuré', ''],
    ['vault', 'Drive requis à la connexion', 'Multi-fichiers', 'Non mesuré', '']
  ]);
  assert.equal(calls.filter(call => call.options?.method === 'POST').length, 0);

  await elements.get('#count-files').handlers.click();
  assert.equal(rows[0].children[3].textContent, 'Export possible');
  assert.deepEqual(rows[0].children[4].children.map(gauge => gauge.children[0].textContent),
    ['3 / 200 fichiers', '1,5 / 50 Mio']);
  assert.deepEqual(rows[0].children[4].children.map(gauge => [gauge.children[1].value, gauge.children[1].max]),
    [[3, 200], [1.5 * 1024 * 1024, 50 * 1024 * 1024]]);
  assert.equal(rows[2].children[3].textContent, 'Proche de la limite d’export');
  assert.equal(rows[3].children[3].textContent, 'Trop volumineux pour l’export');
  assert.equal(rows[1].children[4].hidden, true);
  assert.equal(rows[1].children[3].textContent, 'Drive non connecté');
  assert.equal(elements.get('#applications-message').textContent, 'Certaines mesures sont indisponibles.');
  assert.equal(calls.filter(call => call.options?.method === 'POST').length, 4);

  await elements.get('#refresh').handlers.click();
  assert.equal(elements.get('#applications-list').children.length, 4);
  assert.equal(calls.filter(call => call.url === '/api/public/applications').length, 2);
  assert.equal(calls.filter(call => call.options?.method === 'POST').length, 4);
});
