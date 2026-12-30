const list = document.querySelector('#apps');
const message = document.querySelector('#apps-message');

function createElement(tag, className, text = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function art(app) {
  const frame = createElement('span', 'app-art');
  if (app.iconUrl) {
    const icon = document.createElement('img');
    icon.src = app.iconUrl;
    icon.alt = '';
    frame.append(icon);
  } else {
    const initial = createElement('span', '', app.name.charAt(0).toLocaleUpperCase('fr'));
    initial.setAttribute('aria-hidden', 'true');
    frame.append(initial);
  }
  return frame;
}

function arrow() {
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(svgNamespace, 'svg');
  icon.setAttribute('class', 'nz-icon');
  const use = document.createElementNS(svgNamespace, 'use');
  use.setAttribute('href', '/theme/icons.svg#arrow-right');
  icon.append(use);
  const circle = createElement('span', 'app-open');
  circle.setAttribute('aria-hidden', 'true');
  circle.append(icon);
  return circle;
}

function appCard(app) {
  const footer = createElement('span', 'app-foot');
  footer.append(createElement('span', '', new URL(app.url).host), arrow());
  const body = createElement('div', 'app-body');
  body.append(createElement('h3', '', app.name));
  if (app.description) body.append(createElement('p', '', app.description));
  body.append(footer);
  const link = createElement('a', 'app');
  link.href = app.url;
  link.dataset.color = app.color;
  link.append(art(app), body);
  const item = document.createElement('li');
  item.append(link);
  return item;
}

async function loadApplications() {
  try {
    const response = await fetch('/api/public/applications', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { applications } = await response.json();
    list.replaceChildren(...applications.map(appCard));
    message.textContent = applications.length ? '' : 'Aucune application pour le moment.';
  } catch {
    message.textContent = 'Impossible de charger les applications. Rechargez la page.';
  }
  message.hidden = !message.textContent;
}

// Google ajoute ?auth ou ?drive au retour : ces paramètres ne prouvent rien, /api/session fait foi.
const url = new URL(location.href);
if (url.searchParams.has('auth') || url.searchParams.has('drive')) {
  url.searchParams.delete('auth');
  url.searchParams.delete('drive');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}
loadApplications();
