import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

class Element {
  constructor() {
    this.textContent = '';
    this.handlers = {};
    this.disabled = false;
    this.classList = { toggle() {} };
  }
  addEventListener(name, handler) { this.handlers[name] = handler; }
}

test('La page Service affiche les statistiques et les recharge avec le bouton Actualiser', async () => {
  const elements = new Map();
  const calls = [];
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    }
  };
  const fetch = async url => {
    calls.push(url);
    return { ok: true, json: async () => ({
      status: 'ok', checks: { api: 'ok', sqlite: 'ok' },
      statistics: { totalUsers: 5, activeUsers: 3, connectedDrives: 4, registeredApplications: 2 }
    }) };
  };
  const script = readFileSync(new URL('../src/http/service/service.js', import.meta.url), 'utf8');
  runInNewContext(script, { document, fetch, Intl, Date });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(elements.get('#service-status').textContent, 'API opérationnelle');
  assert.deepEqual(['#total-users', '#active-users', '#connected-drives', '#registered-apps']
    .map(selector => elements.get(selector).textContent), ['5', '3', '4', '2']);
  assert.deepEqual(calls, ['/api/admin/status']);

  await elements.get('#refresh').handlers.click();
  assert.deepEqual(calls, ['/api/admin/status', '/api/admin/status']);
  assert.equal(elements.get('#refresh').disabled, false);
});
