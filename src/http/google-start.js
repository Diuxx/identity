/**
 * URL de départ vers Google pour les pages du service. Elle part toujours de
 * PUBLIC_BASE_URL : le cookie OAuth est ainsi créé sur le même hôte que le callback.
 * L'application interne « demo » est la seule associée à cette origine.
 */
export function googleStartUrl(publicBaseUrl, type, returnPath) {
  const url = new URL(`/auth/${type === 'drive' ? 'drive' : 'google'}/start`, publicBaseUrl);
  url.searchParams.set('app', 'demo');
  url.searchParams.set('return_to', new URL(returnPath, publicBaseUrl).href);
  return url.href;
}
