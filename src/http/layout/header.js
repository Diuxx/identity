const menu = document.querySelector('#profile-menu');
const profile = {
  name: menu.querySelector('[data-profile-name]'),
  email: menu.querySelector('[data-profile-email]'),
  drive: menu.querySelector('[data-profile-drive]'),
  photo: menu.querySelector('[data-profile-photo]'),
  initial: menu.querySelector('[data-profile-initial]'),
  icon: menu.querySelector('[data-profile-icon]'),
  login: menu.querySelector('[data-login]'),
  driveLogin: menu.querySelector('[data-drive-login]'),
  logout: menu.querySelector('[data-logout]'),
  logoutSeparator: menu.querySelector('[data-logout-separator]')
};
const status = {
  root: document.querySelector('[data-session-status]'),
  label: document.querySelector('[data-session-status-label]')
};
const DRIVE_STATES = {
  connected: { state: 'success', label: 'Drive connecté' },
  reconnect: { state: 'attention', label: 'Drive à réautoriser' },
  none: { state: 'none', label: 'Drive non connecté' }
};
const themeColor = document.querySelector('meta[name="theme-color"]');

async function readJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function showStatus({ state, label }) {
  status.root.dataset.state = state;
  status.label.textContent = label;
  status.root.hidden = false;
}

// L'initiale reste affichée tant que la photo Google n'est pas chargée, ou si elle ne peut pas l'être.
function showPhoto(url) {
  profile.photo.hidden = true;
  profile.photo.parentElement.classList.remove('has-photo');
  if (url) profile.photo.src = url;
  else profile.photo.removeAttribute('src');
}

function showLoadedPhoto() {
  profile.photo.hidden = false;
  profile.initial.hidden = true;
  profile.photo.parentElement.classList.add('has-photo');
}

function showProfile(name, user = null) {
  profile.name.textContent = name;
  profile.email.textContent = user ? user.email : 'Connexion via Google';
  profile.initial.textContent = user ? name.charAt(0).toLocaleUpperCase('fr') : '';
  profile.initial.hidden = !user;
  profile.icon.hidden = Boolean(user);
  profile.login.hidden = Boolean(user);
  profile.logout.hidden = !user;
  profile.logoutSeparator.hidden = !user;
  showPhoto(user?.picture);
  // Éléments d'une page destinés aux seuls visiteurs non connectés.
  for (const element of document.querySelectorAll('[data-signed-out]')) element.hidden = Boolean(user);
}

function showDrive(session) {
  const drive = !session.driveConnected ? DRIVE_STATES.none
    : session.driveReconnectRequired ? DRIVE_STATES.reconnect : DRIVE_STATES.connected;
  profile.drive.textContent = drive.label;
  profile.drive.hidden = false;
  profile.driveLogin.hidden = drive !== DRIVE_STATES.reconnect;
  showStatus(drive);
}

function hideDrive(label) {
  profile.drive.hidden = true;
  profile.driveLogin.hidden = true;
  showStatus({ state: 'none', label });
}

async function refreshProfile() {
  try {
    const session = await readJson('/api/session');
    const { user } = session;
    showProfile(user ? user.name?.trim() || 'Compte Google' : 'Non connecté', user);
    if (user) showDrive(session);
    else hideDrive('Non connecté');
  } catch {
    showProfile('Session indisponible');
    hideDrive('Session indisponible');
  }
}

// Simple confort d'affichage : le serveur protège lui-même ces pages et leurs données.
async function refreshAdminLinks() {
  const links = document.querySelectorAll('[data-admin], [data-demo]');
  const isAdmin = await readJson('/api/home/access').then(access => access.isAdmin === true, () => false);
  for (const link of links) link.hidden = !isAdmin;
}

async function logout() {
  profile.logout.disabled = true;
  try {
    const response = await fetch('/api/logout', { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    location.reload();
  } catch {
    profile.email.textContent = 'Déconnexion impossible. Réessayez.';
    menu.open = true;
    profile.logout.disabled = false;
  }
}

function syncThemeColor() {
  themeColor.content = getComputedStyle(document.documentElement).getPropertyValue('--color-background').trim();
}

function refresh() {
  refreshProfile();
  refreshAdminLinks();
}

window.nicolabzTheme.initializeToggle(document.querySelector('[data-theme-toggle]'));
window.nicolabzComponents.initializeDropdown(menu);
window.addEventListener('nicolabz-theme-change', syncThemeColor);
// Émis par la page de démonstration après sa propre déconnexion.
window.addEventListener('session-change', refresh);
profile.photo.addEventListener('load', showLoadedPhoto);
profile.logout.addEventListener('click', logout);
syncThemeColor();
refresh();
