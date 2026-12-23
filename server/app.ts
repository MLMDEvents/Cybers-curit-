import express, { type Request, type Response } from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import type { ClientMsg } from '../shared/types.js';
import type { Config } from './config.js';
import { openDb, type DB } from './db.js';
import { RegieAuth, randomToken, sha256 } from './auth.js';
import { Store, cleanMeta } from './store.js';
import { Hub, CommandError } from './live.js';
import { validateContent } from './content/validate.js';
import { exportCsv } from './export.js';
import { defaultContent } from './content/defaultContent.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export interface App {
  server: http.Server;
  db: DB;
  store: Store;
  hub: Hub;
  close: () => Promise<void>;
}

const wrap = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof CommandError) return res.status(e.status).json({ error: e.message, needConfirm: e.needConfirm });
    const msg = e instanceof Error ? e.message : 'Erreur';
    res.status(400).json({ error: msg });
  }
};

export function createApp(cfg: Config, opts: { dbFile?: string; clientDir?: string } = {}): App {
  const db = openDb(opts.dbFile ?? cfg.dbFile);
  const store = new Store(db);
  const hub = new Hub(store, cfg);
  const auth = new RegieAuth(db, cfg);
  const app = express();
  if (cfg.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // En-têtes de sécurité : pas de ressources externes, pas d'intégration dans un cadre tiers.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (cfg.mode === 'production') res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  app.get('/healthz', (_req, res) => res.json({ ok: true, mode: cfg.mode }));

  // ---------- Public ----------
  app.get('/api/public/config', (_req, res) => res.json({ demo: cfg.mode === 'demo' }));

  app.get('/api/public/sessions/:code', wrap((req, res) => {
    const s = store.byCode(String(req.params.code));
    if (!s || s.status === 'draft') return res.status(404).json({ error: 'Séance introuvable. Vérifiez le code.' });
    res.json(store.publicInfo(s, cfg.mode === 'demo'));
  }));

  app.post('/api/public/sessions/:code/join', wrap((req, res) => {
    const s = store.byCode(String(req.params.code));
    if (!s || s.status === 'draft') return res.status(404).json({ error: 'Séance introuvable.' });
    if (s.status !== 'open') return res.status(409).json({ error: s.status === 'ready' ? 'La salle n’est pas encore ouverte.' : 'Cette séance est terminée.' });
    if (store.participantsCount(s.id) >= cfg.maxParticipants) return res.status(429).json({ error: 'La salle est complète.' });
    // Jeton aléatoire limité à la séance. Aucune donnée personnelle, aucune empreinte de navigateur.
    const token = randomToken();
    db.prepare('INSERT INTO participants (session_id, token_hash, created_at) VALUES (?, ?, ?)').run(s.id, sha256(token), Date.now());
    res.json({ token });
  }));

  app.get('/api/screen/:code/qr.svg', wrap(async (req, res) => {
    const s = store.byCode(String(req.params.code));
    if (!s || req.query.k !== s.projection_key) return res.status(403).end();
    res.type('image/svg+xml').send(await QRCode.toString(`${cfg.publicBaseUrl}/s/${s.code}`, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }));
  }));

  // Média local optionnel, réservé à la projection.
  app.get('/api/screen/:code/media/:file', wrap((req, res) => {
    const s = store.byCode(String(req.params.code));
    if (!s || req.query.k !== s.projection_key) return res.status(403).end();
    const file = String(req.params.file);
    if (!/^[\w.-]+\.(mp4|webm|mov|m4v|png|jpg|jpeg)$/i.test(file)) return res.status(400).end();
    const p = path.join(cfg.mediaDir, file);
    if (!fs.existsSync(p)) return res.status(404).end();
    res.sendFile(p);
  }));

  // ---------- Régie ----------
  app.post('/api/regie/login', wrap((req, res) => {
    const token = auth.login(String(req.body?.user ?? ''), String(req.body?.password ?? ''), req.ip ?? '');
    if (!token) return res.status(401).json({ error: 'Identifiants refusés (ou trop de tentatives, réessayez dans 30 secondes).' });
    res.setHeader('Set-Cookie', auth.cookie(token));
    res.json({ ok: true });
  }));
  app.post('/api/regie/logout', (req, res) => {
    const t = (req.headers.cookie || '').match(/esv_regie=([^;]+)/)?.[1];
    if (t) auth.logout(decodeURIComponent(t));
    res.setHeader('Set-Cookie', auth.cookie('', true));
    res.json({ ok: true });
  });

  const r = express.Router();
  r.use(auth.middleware);
  const sessionOr404 = (req: Request) => {
    const s = store.get(Number(req.params.id));
    if (!s) throw new CommandError('Séance introuvable.', false, 404);
    return s;
  };

  r.get('/me', (req, res) => res.json({ user: (req as Request & { regieUser?: string }).regieUser, demo: cfg.mode === 'demo', publicBaseUrl: cfg.publicBaseUrl, qrProblem: cfg.publicUrlProblem, retentionDays: cfg.retentionDays }));

  r.get('/sessions', (_req, res) => {
    res.json(store.list().map((s) => ({
      id: s.id, code: s.code, title: s.title, city: s.city, client: s.client, date: s.date, status: s.status,
      rehearsal: !!s.rehearsal, rehearsal_of: s.rehearsal_of, participants: store.participantsCount(s.id), frozen: !!s.content_frozen,
    })));
  });

  r.post('/sessions', wrap((req, res) => {
    const s = store.create(cleanMeta(req.body ?? {}));
    res.json({ id: s.id });
  }));

  r.get('/sessions/:id', wrap((req, res) => {
    const s = sessionOr404(req);
    res.json({ ...hub.regieData(s), content: s.content, contentErrors: validateContent(s.content) });
  }));

  r.patch('/sessions/:id', wrap((req, res) => {
    const s = sessionOr404(req);
    if (s.status === 'archived') throw new CommandError('Séance archivée : dupliquez-la pour la modifier.');
    store.updateMeta(s.id, cleanMeta(req.body ?? {}));
    hub.broadcast(s.id);
    res.json({ ok: true });
  }));

  r.put('/sessions/:id/content', wrap((req, res) => {
    const s = sessionOr404(req);
    if (s.content_frozen) throw new CommandError('Contenus figés depuis l’ouverture. Dupliquez la séance pour les modifier.');
    const errors = validateContent(req.body);
    if (errors.length) return res.status(422).json({ error: 'Lot de contenus invalide.', errors });
    store.setContent(s.id, req.body);
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/content/reset', wrap((req, res) => {
    const s = sessionOr404(req);
    if (s.content_frozen) throw new CommandError('Contenus figés depuis l’ouverture.');
    store.setContent(s.id, defaultContent());
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/prepare', wrap((req, res) => {
    const s = sessionOr404(req);
    if (s.status !== 'draft') throw new CommandError('Seule une séance en préparation peut être validée.');
    const errors = validateContent(s.content);
    if (errors.length) return res.status(422).json({ error: 'Lot de contenus invalide.', errors });
    store.setStatus(s.id, 'ready');
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/rehearsal', wrap((req, res) => {
    const s = sessionOr404(req);
    const errors = validateContent(s.content);
    if (errors.length) return res.status(422).json({ error: 'Lot de contenus invalide.', errors });
    // Répétition isolée : séance distincte, code distinct, aucun vote partagé avec la vraie séance.
    const copy = store.create({ title: `RÉPÉTITION — ${s.title}`, city: s.city, client: s.client, date: s.date, logo: s.logo, accent: s.accent, report_contact: s.report_contact, retention_days: 1 }, { content: s.content, rehearsalOf: s.id });
    store.setStatus(copy.id, 'open', { freeze: true });
    res.json({ id: copy.id });
  }));

  r.post('/sessions/:id/open', wrap((req, res) => {
    const s = sessionOr404(req);
    if (!['ready', 'draft'].includes(s.status)) throw new CommandError('Cette séance ne peut plus être ouverte.');
    const errors = validateContent(s.content);
    if (errors.length) return res.status(422).json({ error: 'Lot de contenus invalide.', errors });
    store.setStatus(s.id, 'open', { freeze: true }); // contenus figés à l'ouverture
    hub.broadcast(s.id);
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/close', wrap((req, res) => {
    const s = sessionOr404(req);
    if (s.status !== 'open') throw new CommandError('La séance n’est pas ouverte.');
    if (!req.body?.confirmed) throw new CommandError('Fermer la séance ? Les téléphones afficheront « Séance terminée » et seuls les résultats agrégés seront conservés.', true);
    hub.closeSession(s.id);
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/archive', wrap((req, res) => {
    const s = sessionOr404(req);
    if (s.status === 'open') throw new CommandError('Fermez la séance avant de l’archiver.');
    if (s.status !== 'closed') { hub.closeSession(s.id); }
    store.setStatus(s.id, 'archived');
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/duplicate', wrap((req, res) => {
    const s = sessionOr404(req);
    // Nouvelle date : nouveau code, nouvelle clé de projection, aucun vote antérieur.
    const copy = store.create({ title: s.title.replace(/^RÉPÉTITION — /, ''), city: s.city, client: s.client, date: '', logo: s.logo, accent: s.accent, report_contact: s.report_contact, retention_days: s.retention_days }, { content: s.content });
    res.json({ id: copy.id });
  }));

  r.delete('/sessions/:id', wrap((req, res) => {
    const s = sessionOr404(req);
    if (req.body?.confirmCode !== s.code) throw new CommandError(`Pour supprimer définitivement, saisissez le code de la séance (${s.code}).`, true);
    for (const c of hub.conns.get(s.id) ?? []) c.ws.close(4004, 'deleted');
    store.delete(s.id);
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/projection-key', wrap((req, res) => {
    const s = sessionOr404(req);
    store.rotateProjectionKey(s.id);
    for (const c of hub.conns.get(s.id) ?? []) if (c.role === 'screen') c.ws.close(4003, 'rotated');
    res.json({ ok: true });
  }));

  r.post('/sessions/:id/command', wrap((req, res) => {
    const s = sessionOr404(req);
    hub.command(s.id, String(req.body?.cmd ?? ''), req.body?.args ?? {}, !!req.body?.confirmed);
    res.json({ ok: true });
  }));

  r.get('/sessions/:id/qr.:fmt', wrap(async (req, res) => {
    const s = sessionOr404(req);
    if (cfg.mode === 'production' && cfg.publicUrlProblem) throw new CommandError(cfg.publicUrlProblem);
    const url = `${cfg.publicBaseUrl}/s/${s.code}`; // uniquement l'URL publique, rien de confidentiel
    const name = `QR-${s.code}`;
    if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${name}.${req.params.fmt}"`);
    if (req.params.fmt === 'svg') return res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' }));
    if (req.params.fmt === 'png') return res.type('image/png').send(await QRCode.toBuffer(url, { type: 'png', margin: 4, width: 1200, errorCorrectionLevel: 'M' }));
    res.status(404).end();
  }));

  r.get('/sessions/:id/export.csv', wrap((req, res) => {
    const s = sessionOr404(req);
    res.setHeader('Content-Disposition', `attachment; filename="resultats-${s.code}.csv"`);
    res.type('text/csv; charset=utf-8').send(exportCsv(store, s));
  }));

  r.get('/media', (_req, res) => {
    const files = fs.existsSync(cfg.mediaDir) ? fs.readdirSync(cfg.mediaDir).filter((f) => /\.(mp4|webm|mov|m4v|png|jpg|jpeg)$/i.test(f)) : [];
    res.json({ dir: cfg.mediaDir, files });
  });

  app.use('/api/regie', r);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Introuvable' }));

  // ---------- Interface (fichiers construits par Vite) ----------
  const clientDir = opts.clientDir ?? [path.join(here, '..', '..', 'client'), path.join(here, '..', 'dist', 'client')].find((d) => fs.existsSync(path.join(d, 'index.html')));
  if (clientDir) {
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '30d' }));
    app.use(express.static(clientDir, { index: false, maxAge: 0 }));
    app.get(['/', '/s/:code', '/regie', '/regie/*', '/ecran/:code'], (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  wss.on('connection', (ws, req) => {
    const regieUser = auth.check(req.headers.cookie);
    let conn: ReturnType<Hub['attach']> = null;
    let alive = true;
    ws.on('pong', () => (alive = true));
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 20000);
    ws.on('message', (raw) => {
      let msg: ClientMsg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (msg.type === 'hello') {
        if (conn) hub.detach(conn);
        conn = hub.attach(ws, msg, regieUser);
      } else if (msg.type === 'vote' && conn) hub.handleVote(conn, msg);
      else if (msg.type === 'ping') ws.send('{"type":"pong"}');
    });
    ws.on('close', () => { clearInterval(ping); if (conn) hub.detach(conn); });
  });

  // Purge horaire des séances dont la durée de conservation est dépassée.
  const purge = setInterval(() => store.purgeExpired(cfg.retentionDays), 3600_000);
  purge.unref();

  return {
    server, db, store, hub,
    close: () => new Promise((resolve) => {
      clearInterval(purge);
      for (const c of wss.clients) c.terminate();
      wss.close();
      server.close(() => { db.close(); resolve(); });
    }),
  };
}
