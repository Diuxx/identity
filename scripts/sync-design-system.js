// Copie les fichiers utilisés du design system Nicolabz, qui n'est pas publié sur npm.
// Usage : npm run sync:design-system -- [chemin du dépôt nicolabz-design-system]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const source = path.resolve(process.argv[2] ?? '../nicolabz-design-system');
const target = new URL('../src/http/theme/nicolabz/', import.meta.url);
const files = [
  'styles/theme.css', 'styles/fonts.css', 'styles/typography.css', 'styles/components.css', 'styles/tables.css',
  'styles/icons.css', 'styles/decorations.css', 'styles/layout.css',
  'icons/icons.svg', 'icons/LICENSE', 'theme.js', 'components.js',
  'fonts/hanken-grotesk-latin-wght-normal.woff2', 'fonts/hanken-grotesk-latin-ext-wght-normal.woff2', 'fonts/LICENSE'
];
// Seules les polices gardent leur dossier : leur licence porte le même nom que celle des icônes.
const targetName = file => file.startsWith('fonts/') ? file : path.basename(file);

const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
if (git('status', '--porcelain', '--', 'src')) {
  throw new Error('Le design system contient des modifications non validées.');
}
const commit = git('rev-parse', '--short=7', 'HEAD');
mkdirSync(new URL('fonts/', target), { recursive: true });
for (const file of files) {
  const notice = `Copié de nicolabz-design-system, commit ${commit}. Ne pas modifier : npm run sync:design-system.`;
  const header = file.endsWith('.css') ? `/* ${notice} */\n` : file.endsWith('.js') ? `// ${notice}\n` : '';
  const content = readFileSync(path.join(source, 'src', file));
  writeFileSync(new URL(targetName(file), target), header ? header + content : content);
}
process.stdout.write(`Design system copié depuis le commit ${commit}.\n`);
