const ui = {
  indicator: document.querySelector('#status-indicator'),
  status: document.querySelector('#service-status'),
  description: document.querySelector('#status-description'),
  totalUsers: document.querySelector('#total-users'),
  activeUsers: document.querySelector('#active-users'),
  connectedDrives: document.querySelector('#connected-drives'),
  registeredApps: document.querySelector('#registered-apps'),
  lastCheck: document.querySelector('#last-check'),
  refresh: document.querySelector('#refresh'),
  applicationsList: document.querySelector('#applications-list'),
  applicationsMessage: document.querySelector('#applications-message'),
  countFiles: document.querySelector('#count-files')
};

const numberFormatter = new Intl.NumberFormat('fr-FR');
const sizeFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const MEBIBYTE = 1024 * 1024;
const NEAR_LIMIT_RATIO = 0.8;
const timeFormatter = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const counters = [ui.totalUsers, ui.activeUsers, ui.connectedDrives, ui.registeredApps];
let applications = [];

function showStatus(status, description) {
  ui.indicator.classList.toggle('is-error', status === 'error');
  ui.indicator.classList.toggle('is-loading', status === 'loading');
  ui.status.textContent = {
    ok: 'API opérationnelle',
    loading: 'Vérification…',
    error: 'Statut indisponible'
  }[status];
  ui.description.textContent = description;
}

function displayStatistics(statistics) {
  const values = [
    statistics.totalUsers,
    statistics.activeUsers,
    statistics.connectedDrives,
    statistics.registeredApplications
  ];

  if (!values.every(value => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error('Statistiques invalides');
  }

  counters.forEach((counter, index) => {
    counter.textContent = numberFormatter.format(values[index]);
  });
}

async function refreshOverview() {
  showStatus('loading', 'Contrôle de l’API et de SQLite');

  try {
    const response = await fetch('/api/admin/status', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const result = await response.json();
    if (result.status !== 'ok' || result.checks?.api !== 'ok' || result.checks?.sqlite !== 'ok') {
      throw new Error('Contrôles locaux non confirmés');
    }

    displayStatistics(result.statistics);
    showStatus('ok', 'API et base SQLite accessibles');
  } catch {
    counters.forEach(counter => { counter.textContent = '—'; });
    showStatus('error', 'Impossible de vérifier le service local');
  } finally {
    ui.lastCheck.textContent = timeFormatter.format(new Date());
  }
}

async function refreshPage() {
  ui.refresh.disabled = true;
  try {
    await Promise.all([refreshOverview(), loadApplications()]);
  } finally {
    ui.refresh.disabled = false;
  }
}

function addLabel(row, text, className) {
  const label = document.createElement('span');
  label.className = className;
  label.textContent = text;
  row.append(label);
  return label;
}

function addUsage(row) {
  const usage = document.createElement('div');
  usage.className = 'application-usage';
  usage.hidden = true;
  row.append(usage);
  return usage;
}

function usageGauge(text, value, limit) {
  const gauge = document.createElement('label');
  addLabel(gauge, text, 'application-usage-text');
  const bar = document.createElement('progress');
  bar.className = 'nz-progress';
  bar.max = limit;
  bar.value = value;
  gauge.append(bar);
  return gauge;
}

function exportStatus({ total, bytes, exportLimits }) {
  const ratio = Math.max(total / exportLimits.files, bytes / exportLimits.bytes);
  if (ratio > 1) return 'Trop volumineux pour l’export';
  return ratio >= NEAR_LIMIT_RATIO ? 'Proche de la limite d’export' : 'Export possible';
}

function showUsage(app, counts) {
  const { total, bytes, exportLimits } = counts;
  app.count.textContent = exportStatus(counts);
  app.usage.replaceChildren(
    usageGauge(`${numberFormatter.format(total)} / ${numberFormatter.format(exportLimits.files)} fichiers`,
      total, exportLimits.files),
    usageGauge(`${sizeFormatter.format(bytes / MEBIBYTE)} / ${sizeFormatter.format(exportLimits.bytes / MEBIBYTE)} Mio`,
      bytes, exportLimits.bytes)
  );
  app.usage.hidden = false;
}

function isValidUsage(counts, appId) {
  return counts.appId === appId &&
    [counts.total, counts.bytes].every(value => Number.isSafeInteger(value) && value >= 0) &&
    [counts.exportLimits?.files, counts.exportLimits?.bytes].every(value => Number.isSafeInteger(value) && value > 0);
}

async function loadApplications() {
  applications = [];
  ui.applicationsList.replaceChildren();
  ui.countFiles.disabled = true;
  try {
    const response = await fetch('/api/public/applications', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    if (!Array.isArray(result.applications) || !result.applications.every(app =>
      app && typeof app.id === 'string' && typeof app.requiresDrive === 'boolean' && typeof app.multiple === 'boolean')) {
      throw new Error('Configuration des applications invalide');
    }
    applications = result.applications.map(app => {
      const row = document.createElement('li');
      row.className = 'application-row';
      addLabel(row, app.id, 'application-name');
      addLabel(row, app.requiresDrive ? 'Drive requis à la connexion' : 'Drive facultatif', 'chip enabled');
      addLabel(row, app.multiple ? 'Multi-fichiers' : 'Fichier unique', 'chip planned');
      const count = addLabel(row, 'Non mesuré', 'application-count');
      count.setAttribute('role', 'status');
      const usage = addUsage(row);
      ui.applicationsList.append(row);
      return { id: app.id, count, usage };
    });
    ui.applicationsMessage.textContent = applications.length
      ? 'La mesure n’est lancée qu’à votre demande.'
      : 'Aucune application configurée.';
    ui.countFiles.disabled = applications.length === 0;
  } catch {
    ui.applicationsMessage.textContent = 'Impossible de charger les applications.';
    ui.countFiles.disabled = true;
  }
}

async function countApplicationFiles() {
  ui.countFiles.disabled = true;
  let hasError = false;
  let needsLogin = false;
  for (const app of applications) {
    app.count.textContent = 'Mesure…';
    app.usage.hidden = true;
    try {
      const response = await fetch(`/api/home/applications/${encodeURIComponent(app.id)}/file-count`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store'
      });
      const result = await response.json();
      if (!response.ok) {
        hasError = true;
        if (result.error?.code === 'UNAUTHENTICATED') {
          needsLogin = true;
          app.count.textContent = 'Connexion requise';
        } else if (result.error?.code === 'DRIVE_NOT_CONNECTED') {
          app.count.textContent = 'Drive non connecté';
        } else if (['DRIVE_RECONNECT_REQUIRED', 'DRIVE_ACCESS_DENIED'].includes(result.error?.code)) {
          app.count.textContent = 'Drive à réautoriser';
        } else {
          app.count.textContent = 'Mesure indisponible';
        }
        continue;
      }
      if (!isValidUsage(result, app.id)) throw new Error('Mesure invalide');
      showUsage(app, result);
    } catch {
      hasError = true;
      app.count.textContent = 'Mesure indisponible';
    }
  }
  ui.applicationsMessage.textContent = needsLogin
    ? 'Connectez-vous, puis lancez la mesure pour votre compte.'
    : hasError ? 'Certaines mesures sont indisponibles.' : 'Mesure terminée pour votre compte.';
  ui.countFiles.disabled = false;
}

ui.refresh.addEventListener('click', refreshPage);
ui.countFiles.addEventListener('click', countApplicationFiles);
refreshPage();
