import { requireCondition } from './errors.js';

/** Couleurs du cadre d'une application ; leurs teintes sont dans src/http/layout/base.css. */
export const APP_COLORS = ['peche', 'vert', 'prune', 'bleu', 'gris'];
export const DEFAULT_APP_COLOR = 'gris';
const ICON_MAX_BYTES = 200 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SVG_START = /^\uFEFF?\s*(?:<\?xml[^>]*\?>\s*)?(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*<svg[\s>]/i;

export function defaultAppName(appId) {
  return appId.charAt(0).toUpperCase() + appId.slice(1);
}

function detectIconType(data) {
  if (data.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (SVG_START.test(data.toString('utf8'))) return 'image/svg+xml';
  return null;
}

/** Le type vient du contenu du fichier, jamais de ce qu'annonce le navigateur. */
export function parseIcon(base64) {
  const data = Buffer.from(base64, 'base64');
  requireCondition(data.length <= ICON_MAX_BYTES, 413, 'ICON_TOO_LARGE', 'L’icône dépasse 200 Ko.');
  const type = detectIconType(data);
  requireCondition(type, 400, 'INVALID_ICON', 'L’icône doit être une image SVG, PNG ou WebP.');
  return { type, data };
}
