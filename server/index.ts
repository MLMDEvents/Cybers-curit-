import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { defaultContent } from './content/defaultContent.js';

const cfg = loadConfig();
const app = createApp(cfg);

// Mode démonstration : une séance d'exemple prête à l'emploi, dans une base séparée.
if (cfg.mode === 'demo' && app.store.list().length === 0) {
  const s = app.store.create({ title: 'Et si c’était vous ?', city: 'Ville de démonstration', client: 'Client fictif', date: new Date().toISOString().slice(0, 10), report_contact: 'Support informatique — poste 1234 (exemple)' }, { content: defaultContent(), code: 'ESVDEM' });
  app.store.setStatus(s.id, 'open', { freeze: true });
}

app.server.listen(cfg.port, cfg.host, () => {
  console.log(`[esv] mode ${cfg.mode.toUpperCase()} — http://${cfg.host}:${cfg.port}`);
  console.log(`[esv] base de données : ${cfg.dbFile}`);
  if (cfg.publicUrlProblem) console.warn(`[esv] ATTENTION QR : ${cfg.publicUrlProblem}`);
  if (cfg.mode === 'demo') console.warn('[esv] Démonstration : identifiants régie par défaut « regie » / « demo-regie ». Ne pas utiliser en salle.');
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => process.exit(0)));
