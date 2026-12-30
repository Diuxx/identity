import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const source = readFileSync(new URL('../ops/backup-service.sh', import.meta.url), 'utf8');
const program = source.match(/readonly BACKUP_PROGRAM='([^']+)'/)?.[1];
const projectDir = path.resolve(import.meta.dirname, '..');

function runBackup(database, destination) {
  return spawnSync(process.execPath, ['-e', program, database, destination], {
    cwd: projectDir,
    encoding: 'utf8'
  });
}

test('Backup program copies a live WAL database into a single file', t => {
  assert.ok(program);
  const directory = mkdtempSync(path.join(tmpdir(), 'identity-backup-'));
  const databasePath = path.join(directory, 'identity.sqlite');
  const backupPath = path.join(directory, 'backup.sqlite');
  const live = new Database(databasePath);
  t.after(() => {
    live.close();
    rmSync(directory, { recursive: true, force: true });
  });
  live.pragma('journal_mode = WAL');
  live.exec("CREATE TABLE notes (body TEXT); INSERT INTO notes VALUES ('only in the WAL');");

  const result = runBackup(databasePath, backupPath);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(`${backupPath}-wal`), false);

  const backup = new Database(backupPath, { readonly: true });
  try {
    assert.equal(backup.prepare('SELECT body FROM notes').pluck().get(), 'only in the WAL');
  } finally {
    backup.close();
  }
});

test('Backup program fails when the database is missing', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'identity-backup-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const missing = path.join(directory, 'missing.sqlite');

  assert.notEqual(runBackup(missing, path.join(directory, 'backup.sqlite')).status, 0);
  assert.equal(existsSync(missing), false);
});
