import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DB } from './db.js';
import type { Config } from './config.js';

export const COOKIE = 'esv_regie';
const TTL_MS = 14 * 3600 * 1000;

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

function safeEqual(a: string, b: string): boolean {
  // Comparaison à temps constant sur des empreintes de taille fixe.
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Limiteur simple des tentatives de connexion (par adresse IP) : après 10 échecs, attente de LOGIN_LOCK_SECONDS (30 s par défaut). */
export const LOCK_MS = Math.max(1, Number(process.env.LOGIN_LOCK_SECONDS || 30)) * 1000;
export class RegieAuth {
  // Compteur d'échecs propre à cette instance du serveur (remis à zéro à chaque redémarrage).
  private attempts = new Map<string, { n: number; until: number }>();

  loginAllowed(ip: string): boolean {
    const a = this.attempts.get(ip);
    return !a || a.until < Date.now() || a.n < 10;
  }

  private noteFailure(ip: string) {
    const now = Date.now();
    const a = this.attempts.get(ip);
    if (!a || a.until < now) { this.attempts.set(ip, { n: 1, until: now + LOCK_MS }); return; }
    a.n++;
    if (a.n >= 10) a.until = now + LOCK_MS; // blocage de 30 s à partir du 10e échec
  }

  constructor(private db: DB, private cfg: Config) {}

  login(user: string, password: string, ip: string): string | null {
    if (!this.loginAllowed(ip)) return null;
    const ok = safeEqual(String(user), this.cfg.regieUser) && safeEqual(String(password), this.cfg.regiePassword);
    if (!ok) { this.noteFailure(ip); return null; }
    this.attempts.delete(ip);
    const token = randomToken();
    const now = Date.now();
    this.db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(now);
    this.db.prepare('INSERT INTO admin_sessions (id_hash, username, created_at, expires_at) VALUES (?,?,?,?)').run(sha256(token), user, now, now + TTL_MS);
    return token;
  }

  logout(token: string) {
    this.db.prepare('DELETE FROM admin_sessions WHERE id_hash = ?').run(sha256(token));
  }

  check(cookieHeader: string | undefined): string | null {
    const token = parseCookies(cookieHeader)[COOKIE];
    if (!token) return null;
    const row = this.db.prepare('SELECT username, expires_at FROM admin_sessions WHERE id_hash = ?').get(sha256(token)) as { username: string; expires_at: number } | undefined;
    if (!row || row.expires_at < Date.now()) return null;
    return row.username;
  }

  cookie(token: string, clear = false): string {
    const parts = [`${COOKIE}=${clear ? '' : token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${clear ? 0 : TTL_MS / 1000}`];
    if (this.cfg.secureCookies) parts.push('Secure');
    return parts.join('; ');
  }

  middleware = (req: Request, res: Response, next: NextFunction) => {
    const user = this.check(req.headers.cookie);
    if (!user) return res.status(401).json({ error: 'Authentification de régie requise.' });
    // Protection CSRF : les commandes modifiant l'état exigent un en-tête personnalisé.
    if (req.method !== 'GET' && req.headers['x-esv-regie'] !== '1') return res.status(403).json({ error: 'Requête refusée.' });
    (req as Request & { regieUser?: string }).regieUser = user;
    next();
  };
}
