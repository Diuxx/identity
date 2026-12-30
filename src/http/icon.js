import { requireCondition } from '../lib/errors.js';

/** Un SVG ouvert directement ne doit pouvoir exécuter ni charger quoi que ce soit. */
export function sendIcon(reply, icon) {
  requireCondition(icon, 404, 'ICON_NOT_FOUND', 'Icône introuvable.');
  return reply
    .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    .header('X-Content-Type-Options', 'nosniff')
    .header('Cache-Control', 'private, max-age=300')
    .type(icon.type)
    .send(icon.data);
}
