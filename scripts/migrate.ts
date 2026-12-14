// Applique les migrations SQL sur la base configurée (DB_FILE / DATA_DIR / APP_MODE).
import { loadConfig } from '../server/config.js';
import { openDb, migrate } from '../server/db.js';
const cfg = loadConfig();
const db = openDb(cfg.dbFile);
console.log(`Base : ${cfg.dbFile}`);
console.log(`Migrations appliquées : ${migrate(db).join(', ') || 'aucune (à jour)'}`);
db.close();
