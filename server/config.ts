import path from 'node:path';

export type AppMode = 'demo' | 'production';

export interface Config {
  mode: AppMode;
  port: number;
  host: string;
  dataDir: string;
  dbFile: string;
  mediaDir: string;
  publicBaseUrl: string;
  regieUser: string;
  regiePassword: string;
  retentionDays: number;
  trustProxy: boolean;
  maxParticipants: number;
  secureCookies: boolean;
  /** raison pour laquelle l'adresse publique ne convient pas à un QR de production (null si OK) */
  publicUrlProblem: string | null;
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[?::1\]?|.*\.local$)/i;

export function checkPublicUrl(url: string, mode: AppMode): string | null {
  if (!url) return 'PUBLIC_BASE_URL n’est pas configurée.';
  let u: URL;
  try { u = new URL(url); } catch { return 'PUBLIC_BASE_URL n’est pas une adresse valide.'; }
  if (mode === 'production') {
    if (u.protocol !== 'https:') return 'En production, PUBLIC_BASE_URL doit commencer par https://';
    if (PRIVATE_HOST.test(u.hostname)) return 'Une adresse locale ne peut pas servir de QR de production.';
  }
  if (u.pathname !== '/' || u.search || u.hash) return 'PUBLIC_BASE_URL doit être une adresse racine, sans chemin (ex. https://conf.exemple.fr).';
  return null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mode: AppMode = env.APP_MODE === 'production' ? 'production' : 'demo';
  const dataDir = path.resolve(env.DATA_DIR || './data');
  const publicBaseUrl = (env.PUBLIC_BASE_URL || (mode === 'demo' ? `http://localhost:${env.PORT || 3000}` : '')).replace(/\/+$/, '');
  const regieUser = env.REGIE_USER || (mode === 'demo' ? 'regie' : '');
  const regiePassword = env.REGIE_PASSWORD || (mode === 'demo' ? 'demo-regie' : '');
  if (mode === 'production') {
    const missing: string[] = [];
    if (!regieUser) missing.push('REGIE_USER');
    if (!regiePassword || regiePassword.length < 12) missing.push('REGIE_PASSWORD (12 caractères minimum)');
    if (missing.length) throw new Error(`Configuration de production incomplète : ${missing.join(', ')}`);
  }
  return {
    mode,
    port: Number(env.PORT || 3000),
    host: env.HOST || '0.0.0.0',
    dataDir,
    // Base distincte pour la démonstration : aucune donnée réelle n'y est mélangée.
    dbFile: env.DB_FILE || path.join(dataDir, mode === 'demo' ? 'demo.sqlite' : 'production.sqlite'),
    mediaDir: path.resolve(env.MEDIA_DIR || path.join(dataDir, 'media')),
    publicBaseUrl: publicBaseUrl ? new URL(publicBaseUrl).origin : '',
    regieUser,
    regiePassword,
    retentionDays: Math.max(1, Number(env.RETENTION_DAYS || 30)),
    trustProxy: env.TRUST_PROXY !== '0',
    maxParticipants: Number(env.MAX_PARTICIPANTS || 400),
    secureCookies: mode === 'production' && env.INSECURE_COOKIES !== '1',
    publicUrlProblem: checkPublicUrl(publicBaseUrl ? publicBaseUrl + '/' : '', mode),
  };
}
