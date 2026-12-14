// Essai de charge : N participants simulés (100 par défaut) suivent un quiz complet de 10 mails,
// plus le vote RIB, sur un serveur réel lancé dans un processus séparé (base temporaire).
// Usage : npm run build && npm run loadtest -- 100
// Les mesures sont celles de CETTE machine, en réseau local : elles ne valident pas l'hébergement final.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const N = Number(process.argv[2] || 100);
const PORT = 3200 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'charge-test-mot-de-passe';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esv-charge-'));

const server = spawn(process.execPath, ['dist/server-build/server/index.js'], {
  env: { ...process.env, APP_MODE: 'production', PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, PUBLIC_BASE_URL: 'https://conf.exemple.test', REGIE_USER: 'regie', REGIE_PASSWORD: PASSWORD, INSECURE_COOKIES: '1', MAX_PARTICIPANTS: '1000' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const rss = () => {
  try { return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${server.pid}/status`, 'utf8'))![1]) / 1024; } catch { return NaN; }
};
await new Promise<void>((resolve) => server.stdout!.on('data', (d) => String(d).includes('mode') && resolve()));

let cookie = '';
async function api(method: string, p: string, body?: unknown) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', cookie, 'x-esv-regie': '1' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${p}: ${JSON.stringify(j)}`);
  return j;
}
const pctl = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const fmt = (a: number[]) => `médiane ${pctl(a, 50).toFixed(1)} ms · p95 ${pctl(a, 95).toFixed(1)} ms · max ${Math.max(...a).toFixed(1)} ms`;

await api('POST', '/api/regie/login', { user: 'regie', password: PASSWORD });
const { id } = await api('POST', '/api/regie/sessions', { title: 'Essai de charge', city: 'Test', date: '2027-01-01' });
await api('POST', `/api/regie/sessions/${id}/open`);
const detail = await api('GET', `/api/regie/sessions/${id}`);
const code = detail.session.code as string;
const conduct = detail.content.conduct as { id: string }[];
const cmd = (c: string, args: Record<string, unknown> = {}) => api('POST', `/api/regie/sessions/${id}/command`, { cmd: c, args, confirmed: true });

interface P { ws: WebSocket; last: any; acks: Map<string, (m: any) => void>; snapWaiters: ((m: any) => void)[] }
const t0 = performance.now();
const people: P[] = await Promise.all(Array.from({ length: N }, async () => {
  const { token } = await fetch(`${BASE}/api/public/sessions/${code}/join`, { method: 'POST' }).then((r) => r.json());
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const p: P = { ws, last: null, acks: new Map(), snapWaiters: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.type === 'snapshot') { p.last = m; const w = p.snapWaiters; p.snapWaiters = []; w.forEach((f) => f(m)); }
    if (m.type === 'vote_ack') { p.acks.get(m.reqId)?.(m); p.acks.delete(m.reqId); }
  });
  await new Promise((r) => ws.once('open', r));
  const first = new Promise((r) => p.snapWaiters.push(r));
  ws.send(JSON.stringify({ type: 'hello', role: 'participant', code, token }));
  await first;
  return p;
}));
const joinMs = performance.now() - t0;

const waitAll = (pred: (m: any) => boolean) => Promise.all(people.map((p) => (p.last && pred(p.last) ? Promise.resolve() : new Promise<void>((resolve) => {
  const check = (m: any) => (pred(m) ? resolve() : p.snapWaiters.push(check));
  p.snapWaiters.push(check);
}))));

const voteLat: number[] = [];
const broadcastLat: number[] = [];
const errors: string[] = [];
let lost = 0;
const vote = (p: P, roundId: string, choice: string) => new Promise<void>((resolve) => {
  const reqId = Math.random().toString(36).slice(2);
  const start = performance.now();
  const timer = setTimeout(() => { lost++; resolve(); }, 10000);
  p.acks.set(reqId, (m) => { clearTimeout(timer); voteLat.push(performance.now() - start); if (!m.ok) errors.push(m.reason); resolve(); });
  p.ws.send(JSON.stringify({ type: 'vote', reqId, roundId, choice }));
});

const G = 'fiable', R = 'non_fiable';
const truth = [G, G, G, R, G, G, G, G, R, G];
await cmd('start');
const mailIdx = conduct.findIndex((s) => s.id === 'mail_01');
await cmd('goto', { index: mailIdx });
const memBefore = rss();
for (let i = 0; i < 10; i++) {
  if (i > 0) await cmd('next');
  const s = performance.now();
  await cmd('open_vote');
  await waitAll((m) => m.view.kind === 'vote' && m.view.status === 'open' && m.view.mail?.index === i + 1);
  broadcastLat.push(performance.now() - s);
  const roundId = people[0].last.view.roundId;
  // Tous votent en même temps ; un sur cinq change d'avis ; un sur dix envoie deux fois (double appui).
  await Promise.all(people.map(async (p, k) => {
    const choice = k % 3 === 0 ? (truth[i] === G ? R : G) : truth[i];
    await vote(p, roundId, k % 5 === 0 ? (choice === G ? R : G) : choice);
    if (k % 5 === 0) await vote(p, roundId, choice);
    if (k % 10 === 0) await vote(p, roundId, choice);
  }));
  await cmd('close_vote');
}
const d1 = await api('GET', `/api/regie/sessions/${id}`);
const mailTotals = d1.steps.filter((s: any) => s.id.startsWith('mail_')).map((s: any) => s.round.total);

// Correction : chaque participant reçoit sa propre copie
const sr = performance.now();
await cmd('next');
await cmd('reveal');
await waitAll((m) => m.view.kind === 'quiz_copy');
const revealMs = performance.now() - sr;
const expectedScore = (k: number) => (k % 3 === 0 ? 0 : 10);
const wrongScores = people.filter((p, k) => p.last.view.copy?.correct !== expectedScore(k)).length;

const memAfter = rss();
const report = [
  `Essai de charge — ${N} participants simulés (${new Date().toISOString()})`,
  `Machine : ${os.cpus()[0]?.model ?? '?'} × ${os.cpus().length}, Node ${process.version}, ${os.platform()}`,
  `Entrée de ${N} navigateurs (jeton + connexion + instantané) : ${joinMs.toFixed(0)} ms au total`,
  `Diffusion d'un nouveau mail à tous les téléphones (commande régie → ${N} instantanés reçus) : ${fmt(broadcastLat)}`,
  `Accusé de vote serveur (${voteLat.length} votes) : ${fmt(voteLat)}`,
  `Votes sans accusé (perdus) : ${lost} · refus : ${errors.length}${errors.length ? ` (${[...new Set(errors)].join(', ')})` : ''}`,
  `Votes comptés par mail (attendu ${N} chacun) : ${mailTotals.join(', ')}`,
  `Révélation : ${N} copies personnelles reçues en ${revealMs.toFixed(0)} ms ; scores incorrects : ${wrongScores}`,
  `Mémoire du serveur (RSS) : ${memBefore.toFixed(0)} Mo avant le quiz, ${memAfter.toFixed(0)} Mo après`,
];
console.log(report.join('\n'));
const ok = lost === 0 && errors.length === 0 && mailTotals.every((t: number) => t === N) && wrongScores === 0;
console.log(ok ? 'RÉSULTAT : OK' : 'RÉSULTAT : ÉCHEC');
people.forEach((p) => p.ws.close());
server.kill();
fs.rmSync(dataDir, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
