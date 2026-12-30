-- Présentation des applications sur l'accueil, saisie dans /admin/applications.
ALTER TABLE client_apps ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE client_apps ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE client_apps ADD COLUMN color TEXT NOT NULL DEFAULT 'gris';
ALTER TABLE client_apps ADD COLUMN icon_type TEXT;
ALTER TABLE client_apps ADD COLUMN icon BLOB;
UPDATE client_apps SET name = upper(substr(id, 1, 1)) || substr(id, 2);

-- Passe à 1 quand Google refuse le jeton enregistré, jusqu'à la prochaine autorisation.
ALTER TABLE drive_credentials ADD COLUMN reconnect_required INTEGER NOT NULL DEFAULT 0;
