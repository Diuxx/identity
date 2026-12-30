import { readFileSync } from 'node:fs';
import { readPage } from '../layout/page.js';

const page = readPage(new URL('index.html', import.meta.url), { currentPath: '/confidentialite' });
const styles = readFileSync(new URL('privacy.css', import.meta.url));

export function registerPrivacyRoutes(app) {
  app.get('/confidentialite', (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .type('text/html; charset=utf-8')
    .send(page));
  app.get('/confidentialite/privacy.css', (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .type('text/css; charset=utf-8')
    .send(styles));
}
