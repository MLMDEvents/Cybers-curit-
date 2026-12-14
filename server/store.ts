import crypto from 'node:crypto';
import type { DB } from './db.js';
import type { Content } from './content/types.js';
import { defaultContent } from './content/defaultContent.js';
import { CODE_ALPHABET, validateCode } from './content/validate.js';
import { randomToken } from './auth.js';
import type { SessionPublic, SessionStatus } from '../shared/types.js';

export interface LiveState {
  started: boolean;
  stepIndex: number; // -1 tant que la séance n'a pas démarré
  paused: boolean;
  qr: boolean; // QR affiché en surimpression sur la projection
  detail: string; // détail de correction du quiz affiché en grand
  timeline: number; // nombre d'étapes de la frise déployées
  startedAt: number | null;
  ended: boolean;
  revealed: Record<string, boolean>; // étapes de correction révélées
}

export const initialState = (): LiveState => ({ started: false, stepIndex: -1, paused: false, qr: false, detail: 'overview', timeline: 0, startedAt: null, ended: false, revealed: {} });

export interface SessionRow {
  id: number;
  code: string;
  projection_key: string;
  title: string;
  city: string;
  client: string;
  date: string;
  logo: string | null;
  accent: string;
  report_contact: string;
  status: SessionStatus;
  rehearsal: number;
  rehearsal_of: number | null;
  content_json: string;
  content_frozen: number;
  state_json: string;
  state_version: number;
  retention_days: number | null;
  created_at: number;
  opened_at: number | null;
  closed_at: number | null;
}

export interface Session extends Omit<SessionRow, 'content_json' | 'state_json'> {
  content: Content;
  state: LiveState;
}

export interface RoundRow {
  id: number;
  public_id: string;
  session_id: number;
  step_id: string;
  item: string;
  kind: 'quiz' | 'trial' | 'habit' | 'rib';
  attempt: number;
  status: 'open' | 'closed' | 'revealed' | 'aggregated';
  opened_at: number;
  closed_at: number | null;
  planned_sec: number;
  extra_sec: number;
}

export const META_FIELDS = ['title', 'city', 'client', 'date', 'logo', 'accent', 'report_contact', 'retention_days'] as const;
export type Meta = Partial<Pick<SessionRow, (typeof META_FIELDS)[number]>>;

export function generateCode(db: DB, len = 6): string {
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    const bytes = crypto.randomBytes(len);
    for (let i = 0; i < len; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    if (!db.prepare('SELECT 1 FROM sessions WHERE code = ?').get(code)) return code;
  }
  return generateCode(db, len + 1);
}

export function cleanMeta(input: Record<string, unknown>): Meta {
  const out: Meta = {};
  const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  if ('title' in input) out.title = str(input.title, 120) || 'Et si c’était vous ?';
  if ('city' in input) out.city = str(input.city, 80);
  if ('client' in input) out.client = str(input.client, 120);
  if ('date' in input) {
    const d = str(input.date, 10);
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('La date doit être au format AAAA-MM-JJ.');
    out.date = d;
  }
  if ('accent' in input) {
    const a = str(input.accent, 7);
    if (!/^#[0-9a-fA-F]{6}$/.test(a)) throw new Error('La couleur d’accent doit être au format #RRGGBB.');
    out.accent = a;
  }
  if ('report_contact' in input) out.report_contact = str(input.report_contact, 300);
  if ('logo' in input) {
    const l = input.logo ? String(input.logo) : null;
    if (l && !/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(l)) throw new Error('Logo : fournir une image PNG, JPEG, WebP ou SVG.');
    if (l && l.length > 400_000) throw new Error('Logo trop lourd (300 Ko maximum).');
    out.logo = l;
  }
  if ('retention_days' in input) {
    const r = input.retention_days === null || input.retention_days === '' ? null : Number(input.retention_days);
    if (r !== null && (!Number.isInteger(r) || r < 1 || r > 3650)) throw new Error('Durée de conservation : entre 1 et 3650 jours.');
    out.retention_days = r;
  }
  return out;
}

export class Store {
  private cache = new Map<number, Session>();
  constructor(public db: DB) {}

  private hydrate(row: SessionRow): Session {
    const { content_json, state_json, ...rest } = row;
    return { ...rest, content: JSON.parse(content_json), state: { ...initialState(), ...JSON.parse(state_json || '{}') } };
  }

  get(id: number): Session | null {
    const c = this.cache.get(id);
    if (c) return c;
    const row = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
    if (!row) return null;
    const s = this.hydrate(row);
    this.cache.set(id, s);
    return s;
  }

  byCode(code: string): Session | null {
    const row = this.db.prepare('SELECT id FROM sessions WHERE code = ?').get(String(code).toUpperCase()) as { id: number } | undefined;
    return row ? this.get(row.id) : null;
  }

  invalidate(id: number) { this.cache.delete(id); }

  list(): Session[] {
    const rows = this.db.prepare('SELECT id FROM sessions ORDER BY rehearsal, date DESC, id DESC').all() as { id: number }[];
    return rows.map((r) => this.get(r.id)!).filter(Boolean);
  }

  create(meta: Meta, opts: { content?: Content; rehearsalOf?: number; code?: string } = {}): Session {
    const code = opts.code ?? generateCode(this.db);
    const err = validateCode(code);
    if (err) throw new Error(err);
    const info = this.db.prepare(`INSERT INTO sessions (code, projection_key, title, city, client, date, logo, accent, report_contact, status, rehearsal, rehearsal_of, content_json, state_json, retention_days, created_at)
      VALUES (@code, @key, @title, @city, @client, @date, @logo, @accent, @report_contact, 'draft', @rehearsal, @rehearsal_of, @content, @state, @retention_days, @now)`).run({
      code,
      key: randomToken(18),
      title: meta.title || 'Et si c’était vous ?',
      city: meta.city ?? '',
      client: meta.client ?? '',
      date: meta.date ?? '',
      logo: meta.logo ?? null,
      accent: meta.accent ?? '#F5C400',
      report_contact: meta.report_contact ?? '',
      rehearsal: opts.rehearsalOf ? 1 : 0,
      rehearsal_of: opts.rehearsalOf ?? null,
      content: JSON.stringify(opts.content ?? defaultContent()),
      state: JSON.stringify(initialState()),
      retention_days: meta.retention_days ?? null,
      now: Date.now(),
    });
    return this.get(Number(info.lastInsertRowid))!;
  }

  updateMeta(id: number, meta: Meta) {
    const keys = Object.keys(meta) as (keyof Meta)[];
    if (!keys.length) return;
    this.db.prepare(`UPDATE sessions SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...meta, id });
    this.invalidate(id);
  }

  setContent(id: number, content: Content) {
    this.db.prepare('UPDATE sessions SET content_json = ? WHERE id = ? AND content_frozen = 0').run(JSON.stringify(content), id);
    this.invalidate(id);
  }

  setStatus(id: number, status: SessionStatus, extra: { freeze?: boolean } = {}) {
    const now = Date.now();
    this.db.prepare(`UPDATE sessions SET status = ?, content_frozen = CASE WHEN ? THEN 1 ELSE content_frozen END,
      opened_at = CASE WHEN ? = 'open' AND opened_at IS NULL THEN ? ELSE opened_at END,
      closed_at = CASE WHEN ? = 'closed' THEN ? ELSE closed_at END WHERE id = ?`).run(status, extra.freeze ? 1 : 0, status, now, status, now, id);
    this.invalidate(id);
  }

  /** Enregistre l'état et incrémente la version (utilisée par les clients pour ignorer un état périmé). */
  saveState(s: Session) {
    s.state_version += 1;
    this.db.prepare('UPDATE sessions SET state_json = ?, state_version = ? WHERE id = ?').run(JSON.stringify(s.state), s.state_version, s.id);
  }

  rotateProjectionKey(id: number) {
    this.db.prepare('UPDATE sessions SET projection_key = ? WHERE id = ?').run(randomToken(18), id);
    this.invalidate(id);
  }

  delete(id: number) {
    this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    this.invalidate(id);
  }

  /** Supprime les séances clôturées dont la durée de conservation est dépassée. */
  purgeExpired(defaultDays: number, now = Date.now()): number[] {
    const rows = this.db.prepare(`SELECT id FROM sessions WHERE closed_at IS NOT NULL AND status IN ('closed','archived')
      AND closed_at + COALESCE(retention_days, ?) * 86400000 < ?`).all(defaultDays, now) as { id: number }[];
    for (const r of rows) this.delete(r.id);
    return rows.map((r) => r.id);
  }

  publicInfo(s: Session, demo: boolean): SessionPublic {
    return { code: s.code, title: s.title, city: s.city, client: s.client, date: s.date, accent: s.accent, logo: s.logo, demo, rehearsal: !!s.rehearsal, status: s.status };
  }

  // ---------- Tours et votes ----------
  roundsFor(sessionId: number): RoundRow[] {
    return this.db.prepare('SELECT * FROM rounds WHERE session_id = ? ORDER BY id').all(sessionId) as RoundRow[];
  }

  latestRound(sessionId: number, stepId: string): RoundRow | undefined {
    return this.db.prepare('SELECT * FROM rounds WHERE session_id = ? AND step_id = ? ORDER BY attempt DESC LIMIT 1').get(sessionId, stepId) as RoundRow | undefined;
  }

  roundByPublicId(publicId: string): RoundRow | undefined {
    return this.db.prepare('SELECT * FROM rounds WHERE public_id = ?').get(publicId) as RoundRow | undefined;
  }

  createRound(sessionId: number, stepId: string, item: string, kind: RoundRow['kind'], plannedSec: number): RoundRow {
    const prev = this.latestRound(sessionId, stepId);
    this.db.prepare(`INSERT INTO rounds (public_id, session_id, step_id, item, kind, attempt, status, opened_at, planned_sec)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`).run(randomToken(9), sessionId, stepId, item, kind, (prev?.attempt ?? 0) + 1, Date.now(), plannedSec);
    return this.latestRound(sessionId, stepId)!;
  }

  setRoundStatus(roundId: number, status: RoundRow['status']) {
    this.db.prepare(`UPDATE rounds SET status = ?, closed_at = CASE WHEN ? = 'open' THEN NULL WHEN closed_at IS NULL THEN ? ELSE closed_at END WHERE id = ?`).run(status, status, Date.now(), roundId);
  }

  extendRound(roundId: number, sec: number) {
    this.db.prepare('UPDATE rounds SET extra_sec = extra_sec + ? WHERE id = ?').run(sec, roundId);
  }

  counts(round: RoundRow): Record<string, number> {
    const rows = round.status === 'aggregated'
      ? (this.db.prepare('SELECT choice, count AS n FROM round_aggregates WHERE round_id = ?').all(round.id) as { choice: string; n: number }[])
      : (this.db.prepare('SELECT choice, COUNT(*) AS n FROM votes WHERE round_id = ? GROUP BY choice').all(round.id) as { choice: string; n: number }[]);
    return Object.fromEntries(rows.map((r) => [r.choice, r.n]));
  }

  total(round: RoundRow): number {
    return Object.values(this.counts(round)).reduce((a, b) => a + b, 0);
  }

  /** Remplace les votes individuels par des agrégats (clôture définitive). Irréversible. */
  aggregate(round: RoundRow) {
    if (round.status === 'aggregated') return;
    this.db.transaction(() => {
      const rows = this.db.prepare('SELECT choice, COUNT(*) AS n FROM votes WHERE round_id = ? GROUP BY choice').all(round.id) as { choice: string; n: number }[];
      const ins = this.db.prepare('INSERT OR REPLACE INTO round_aggregates (round_id, choice, count) VALUES (?, ?, ?)');
      for (const r of rows) ins.run(round.id, r.choice, r.n);
      this.db.prepare('DELETE FROM votes WHERE round_id = ?').run(round.id);
      this.setRoundStatus(round.id, 'aggregated');
    })();
  }

  upsertVote(roundId: number, participantId: number, choice: string) {
    this.db.prepare(`INSERT INTO votes (round_id, participant_id, choice, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (round_id, participant_id) DO UPDATE SET choice = excluded.choice, updated_at = excluded.updated_at`).run(roundId, participantId, choice, Date.now());
  }

  myVote(roundId: number, participantId: number): string | undefined {
    const r = this.db.prepare('SELECT choice FROM votes WHERE round_id = ? AND participant_id = ?').get(roundId, participantId) as { choice: string } | undefined;
    return r?.choice;
  }

  myQuizVotes(sessionId: number, participantId: number): Record<string, string> {
    // Dernier tour de chaque mail uniquement.
    const rows = this.db.prepare(`SELECT r.item, v.choice FROM rounds r JOIN votes v ON v.round_id = r.id
      WHERE r.session_id = ? AND r.kind = 'quiz' AND v.participant_id = ?
      AND r.attempt = (SELECT MAX(attempt) FROM rounds r2 WHERE r2.session_id = r.session_id AND r2.step_id = r.step_id)`).all(sessionId, participantId) as { item: string; choice: string }[];
    return Object.fromEntries(rows.map((r) => [r.item.replace(/^mail:/, ''), r.choice]));
  }

  participantsCount(sessionId: number): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM participants WHERE session_id = ?').get(sessionId) as { n: number }).n;
  }
}
