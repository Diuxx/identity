import { readFileSync } from 'node:fs';
import { readPage } from '../layout/page.js';

const pages = [
  { route: '/confidentialite', filename: 'index.html' },
  { route: '/conditions', filename: 'terms.html' }
].map(({ route, filename }) => ({
  route,
  content: readPage(new URL(filename, import.meta.url), { currentPath: route })
}));
const styles = readFileSync(new URL('privacy.css', import.meta.url));

export function registerPrivacyRoutes(app) {
  for (const page of pages) {
    app.get(page.route, (_request, reply) => reply
      .header('Cache-Control', 'no-store')
      .type('text/html; charset=utf-8')
      .send(page.content));
  }
  app.get('/confidentialite/privacy.css', (_request, reply) => reply
    .header('Cache-Control', 'no-store')
    .type('text/css; charset=utf-8')
    .send(styles));
}
