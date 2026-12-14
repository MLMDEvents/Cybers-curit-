import WebSocket from 'ws';
import type { AddressInfo } from 'node:net';
import { loadConfig } from '../server/config.js';
import { createApp, type App } from '../server/app.js';
import type { ServerMsg } from '../shared/types.js';

export interface TestServer { app: App; base: string; wsUrl: string; cookie: string }

export async function startServer(env: Record<string, string> = {}): Promise<TestServer> {
  const cfg = loadConfig({ APP_MODE: 'demo', PUBLIC_BASE_URL: 'https://conf.exemple.test', REGIE_USER: 'regie', REGIE_PASSWORD: 'motdepasse-test-123', ...env } as NodeJS.ProcessEnv);
  const app = createApp(cfg, { dbFile: ':memory:', clientDir: '/nonexistent' });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  const port = (app.server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(`${base}/api/regie/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'regie', password: 'motdepasse-test-123' }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  return { app, base, wsUrl: `ws://127.0.0.1:${port}/ws`, cookie };
}

export async function api(t: TestServer, method: string, path: string, body?: unknown, regie = true) {
  const res = await fetch(`${t.base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(regie ? { cookie: t.cookie, 'x-esv-regie': '1' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json, text };
}

/** Crée une séance ouverte et renvoie id + code + clé de projection. */
export async function openSession(t: TestServer, title = 'Test') {
  const { json } = await api(t, 'POST', '/api/regie/sessions', { title, city: 'Lyon', date: '2027-01-15' });
  await api(t, 'POST', `/api/regie/sessions/${json.id}/prepare`);
  const o = await api(t, 'POST', `/api/regie/sessions/${json.id}/open`);
  if (o.status !== 200) throw new Error(JSON.stringify(o.json));
  const s = t.app.store.get(json.id)!;
  return { id: s.id, code: s.code, key: s.projection_key };
}

export async function cmd(t: TestServer, id: number, c: string, args: Record<string, unknown> = {}, confirmed = false) {
  const r = await api(t, 'POST', `/api/regie/sessions/${id}/command`, { cmd: c, args, confirmed });
  if (r.status !== 200) throw new Error(`${c}: ${JSON.stringify(r.json)}`);
  return r;
}

export class Client {
  ws!: WebSocket;
  msgs: ServerMsg[] = [];
  last: any = null;
  waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  constructor(public url: string, public hello: any, public headers: Record<string, string> = {}) {}
  async connect() {
    this.ws = new WebSocket(this.url, { headers: this.headers });
    this.ws.on('message', (raw) => {
      const m = JSON.parse(String(raw)) as ServerMsg;
      this.msgs.push(m);
      if (m.type === 'snapshot') this.last = m;
      this.waiters = this.waiters.filter((w) => (w.pred(m) ? (w.resolve(m), false) : true));
    });
    await new Promise((r, j) => { this.ws.once('open', r); this.ws.once('error', j); });
    const first = this.next(() => true);
    this.ws.send(JSON.stringify(this.hello));
    return first;
  }
  next(pred: (m: ServerMsg) => boolean, timeout = 3000): Promise<ServerMsg> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), timeout);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    });
  }
  /** Attend un instantané vérifiant pred (renvoie tout de suite le dernier reçu s'il convient). */
  snapshot(pred: (m: any) => boolean = () => true) {
    if (this.last && pred(this.last)) return Promise.resolve(this.last);
    return this.next((m) => m.type === 'snapshot' && pred(m));
  }
  async vote(roundId: string, choice: string, reqId = Math.random().toString(36).slice(2)) {
    const p = this.next((m) => m.type === 'vote_ack' && (m as any).reqId === reqId);
    this.ws.send(JSON.stringify({ type: 'vote', reqId, roundId, choice }));
    return p as Promise<any>;
  }
  close() { this.ws.close(); }
}

export async function participant(t: TestServer, code: string, token?: string) {
  if (!token) {
    const j = await api(t, 'POST', `/api/public/sessions/${code}/join`, {}, false);
    token = j.json.token;
  }
  const c = new Client(t.wsUrl, { type: 'hello', role: 'participant', code, token });
  (c as any).token = token;
  await c.connect();
  return c;
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
