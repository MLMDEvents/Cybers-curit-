import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, Client, cmd, openSession, participant, startServer, wait, type TestServer } from './helpers.js';

let t: TestServer;
beforeAll(async () => { t = await startServer(); });
afterAll(async () => { await t.app.close(); });

const stepIndex = (id: number, stepId: string) => t.app.store.get(id)!.content.conduct.findIndex((s) => s.id === stepId);
const FORBIDDEN = /"expected"|"correction"|"clue"|verdict|"cue"|"note"|Corrigé/;

async function goToStep(id: number, stepId: string) {
  const s = t.app.store.get(id)!;
  if (!s.state.started) await cmd(t, id, 'start');
  await cmd(t, id, 'goto', { index: stepIndex(id, stepId) }, true);
}

describe('Accès et sécurité', () => {
  it('la régie exige une authentification serveur', async () => {
    const r = await api(t, 'GET', '/api/regie/sessions', undefined, false);
    expect(r.status).toBe(401);
    const bad = await fetch(`${t.base}/api/regie/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'regie', password: 'faux' }) });
    expect(bad.status).toBe(401);
  });
  it('après 10 mots de passe erronés, attente courte (30 s) puis nouvel essai possible', async () => {
    const t2 = await startServer();
    const login = (password: string) => fetch(`${t2.base}/api/regie/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'regie', password }) });
    for (let i = 0; i < 10; i++) expect((await login('faux')).status).toBe(401);
    const blocked = await login('motdepasse-test-123');
    expect(blocked.status).toBe(401);
    expect((await blocked.json()).error).toMatch(/30 secondes/);
    await t2.app.close();
  });
  it('commande sans en-tête anti-CSRF refusée', async () => {
    const { id } = await openSession(t);
    const r = await fetch(`${t.base}/api/regie/sessions/${id}/command`, { method: 'POST', headers: { cookie: t.cookie, 'content-type': 'application/json' }, body: '{"cmd":"start"}' });
    expect(r.status).toBe(403);
  });
  it('le code de salle et la projection ne donnent aucun droit de régie', async () => {
    const { id, code, key } = await openSession(t);
    const screen = new Client(t.wsUrl, { type: 'hello', role: 'screen', code, key });
    await screen.connect();
    // une projection ne peut pas voter / ouvrir un vote
    await goToStep(id, 'vote_accueil');
    await cmd(t, id, 'open_vote');
    const snap: any = await participant(t, code).then((p) => p.last);
    const ack = await screen.vote(snap.view.roundId, 'oui');
    expect(ack.ok).toBe(false);
    // un participant ne peut pas se connecter en régie
    const fake = new Client(t.wsUrl, { type: 'hello', role: 'regie', sessionId: id });
    const m: any = await fake.connect();
    expect(m.type).toBe('error');
    // mauvaise clé de projection refusée
    const bad = new Client(t.wsUrl, { type: 'hello', role: 'screen', code, key: 'mauvaise' });
    expect(((await bad.connect()) as any).type).toBe('error');
    screen.close(); fake.close(); bad.close();
  });
});

describe('Deux séances en parallèle', () => {
  it('aucune réponse ne se mélange', async () => {
    const A = await openSession(t, 'A');
    const B = await openSession(t, 'B');
    for (const s of [A, B]) { await goToStep(s.id, 'vote_accueil'); await cmd(t, s.id, 'open_vote'); }
    const pa = await participant(t, A.code);
    const pb = await participant(t, B.code);
    const ra = pa.last.view.roundId, rb = pb.last.view.roundId;
    expect((await pa.vote(ra, 'oui')).ok).toBe(true);
    expect((await pb.vote(rb, 'non')).ok).toBe(true);
    // voter dans le tour de l'autre séance est refusé
    expect((await pa.vote(rb, 'oui')).ok).toBe(false);
    const sa = t.app.store.get(A.id)!, sb = t.app.store.get(B.id)!;
    expect(t.app.store.counts(t.app.store.latestRound(sa.id, 'vote_accueil')!)).toEqual({ oui: 1 });
    expect(t.app.store.counts(t.app.store.latestRound(sb.id, 'vote_accueil')!)).toEqual({ non: 1 });
    pa.close(); pb.close();
  });
});

describe('Plusieurs appareils et robustesse des votes', () => {
  it('changement de vue répercuté sur téléphones, projection et régie', async () => {
    const { id, code, key } = await openSession(t);
    const p1 = await participant(t, code);
    const p2 = await participant(t, code);
    const screen = new Client(t.wsUrl, { type: 'hello', role: 'screen', code, key });
    await screen.connect();
    const regie = new Client(t.wsUrl, { type: 'hello', role: 'regie', sessionId: id }, { cookie: t.cookie });
    await regie.connect();
    expect(p1.last.view.kind).toBe('waiting');
    expect(screen.last.view.kind).toBe('welcome');
    const waits = [p1.snapshot((m) => m.view.kind === 'vote'), p2.snapshot((m) => m.view.kind === 'vote'), screen.snapshot((m) => m.view.kind === 'vote'), regie.next((m) => m.type === 'regie' && (m as any).data.round?.status === 'open')];
    await goToStep(id, 'mail_06');
    await cmd(t, id, 'open_vote');
    await Promise.all(waits);
    expect(p1.last.view.mail.id).toBe('06');
    expect(p1.last.view.title).toBe('Mail 06 sur 10');
    // Aucun corrigé dans ce qui part vers le téléphone ou la projection
    expect(JSON.stringify(p1.last)).not.toMatch(FORBIDDEN);
    expect(JSON.stringify(screen.last)).not.toMatch(FORBIDDEN);
    expect(screen.last.view.count).toBe(0);
    [p1, p2, screen, regie].forEach((c) => c.close());
  });

  it('double appui, vert puis rouge, deux onglets, rechargement, envoi après clôture : un seul vote', async () => {
    const { id, code, key } = await openSession(t);
    await goToStep(id, 'mail_04');
    await cmd(t, id, 'open_vote');
    const screen = new Client(t.wsUrl, { type: 'hello', role: 'screen', code, key });
    await screen.connect();
    const tab1 = await participant(t, code);
    const token = (tab1 as any).token;
    const tab2 = await participant(t, code, token); // second onglet, même navigateur
    const roundId = tab1.last.view.roundId;
    // double appui (même requête répétée) puis doublon réseau
    const a1 = await tab1.vote(roundId, 'fiable', 'req-1');
    const a2 = await tab1.vote(roundId, 'fiable', 'req-1');
    expect(a1.ok && a2.ok).toBe(true);
    // l'autre onglet voit la sélection
    const synced = await tab2.snapshot((m) => m.mine?.choice === 'fiable').catch(() => null);
    expect(synced).not.toBeNull();
    // modification vert → rouge depuis l'autre onglet
    expect((await tab2.vote(roundId, 'non_fiable')).ok).toBe(true);
    // rechargement en plein vote : nouvel instantané avec le choix actuel
    tab1.close();
    const reloaded = await participant(t, code, token);
    expect(reloaded.last.mine).toEqual({ roundId, choice: 'non_fiable' });
    expect(reloaded.last.view.status).toBe('open');
    const round = t.app.store.roundByPublicId(roundId)!;
    expect(t.app.store.counts(round)).toEqual({ non_fiable: 1 });
    // choix absent refusé
    expect((await reloaded.vote(roundId, 'peut-etre')).reason).toBe('invalid');
    // clôture puis envoi tardif (téléphone verrouillé qui se réveille)
    await cmd(t, id, 'close_vote');
    const late = await reloaded.vote(roundId, 'fiable');
    expect(late).toMatchObject({ ok: false, reason: 'closed' });
    expect(t.app.store.counts(t.app.store.roundByPublicId(roundId)!)).toEqual({ non_fiable: 1 });
    await wait(300);
    expect(screen.last.view.status).toBe('closed');
    // le choix tardif n'est jamais transmis à la question suivante
    await cmd(t, id, 'next');
    await cmd(t, id, 'open_vote');
    const next = await reloaded.snapshot((m) => m.view.kind === 'vote' && m.view.status === 'open' && m.view.mail?.id === '05');
    expect((next as any).mine).toBeNull();
    const stale = await reloaded.vote(roundId, 'fiable');
    expect(stale.ok).toBe(false);
    const r5 = t.app.store.latestRound(id, 'mail_05')!;
    expect(t.app.store.total(r5)).toBe(0);
    [screen, tab2, reloaded].forEach((c) => c.close());
  });

  it('coupure réseau : reconnexion avec instantané à jour', async () => {
    const { id, code } = await openSession(t);
    const p = await participant(t, code);
    const token = (p as any).token;
    p.ws.terminate(); // coupure brutale
    await goToStep(id, 'quiz_regle');
    const back = await participant(t, code, token);
    expect(back.last.view.kind).toBe('message');
    expect(back.last.view.title).toBe('Dix mails, deux intrus');
    back.close();
  });

  it('un jeton d’une autre séance est refusé', async () => {
    const A = await openSession(t);
    const B = await openSession(t);
    const p = await participant(t, A.code);
    const c = new Client(t.wsUrl, { type: 'hello', role: 'participant', code: B.code, token: (p as any).token });
    const m: any = await c.connect();
    expect(m.code).toBe('unknown_token');
    p.close(); c.close();
  });
});

describe('Quiz complet', () => {
  it('aucun corrigé avant la révélation, puis copie personnelle 10/10, 8/10, 2/10 et retardataire', async () => {
    const { id, code, key } = await openSession(t);
    const perfect = await participant(t, code);
    const allGreen = await participant(t, code);
    const allRed = await participant(t, code);
    const late = await participant(t, code);
    const screen = new Client(t.wsUrl, { type: 'hello', role: 'screen', code, key });
    await screen.connect();
    const G = 'fiable', R = 'non_fiable';
    const perfectSeq = [G, G, G, R, G, G, G, G, R, G];
    await goToStep(id, 'mail_01');
    for (let i = 0; i < 10; i++) {
      if (i > 0) await cmd(t, id, 'next');
      await cmd(t, id, 'open_vote');
      const s = await perfect.snapshot((m) => m.view.kind === 'vote' && m.view.status === 'open' && m.view.mail.index === i + 1);
      const rid = (s as any).view.roundId;
      await perfect.vote(rid, perfectSeq[i]);
      await allGreen.vote(rid, G);
      await allRed.vote(rid, R);
      if (i >= 2) await late.vote(rid, i === 4 || i === 5 ? R : perfectSeq[i]);
      await cmd(t, id, 'close_vote');
      const closed: any = await perfect.snapshot((m) => m.view.kind === 'vote' && m.view.status === 'closed');
      expect(closed.view.afterClose).toBe(i === 9 ? 'En attente de la correction' : 'En attente du prochain mail');
      for (const c of [perfect, screen]) { const j = JSON.stringify(c.last); const m = FORBIDDEN.exec(j); if (m) console.log(m[0], j.slice(Math.max(0, m.index - 150), m.index + 60)); expect(j).not.toMatch(FORBIDDEN); }
    }
    await cmd(t, id, 'next'); // étape de correction, pas encore révélée
    await wait(100);
    expect(perfect.last.view.kind).toBe('waiting');
    expect(JSON.stringify(screen.last)).not.toMatch(FORBIDDEN);
    await cmd(t, id, 'reveal');
    const got = await Promise.all([perfect, allGreen, allRed, late].map((c) => c.snapshot((m) => m.view.kind === 'quiz_copy')));
    const copies = got.map((m: any) => m.view.copy);
    expect(copies[0].correct).toBe(10);
    expect(copies[1].correct).toBe(8);
    expect(copies[2].correct).toBe(2);
    expect(copies[3]).toMatchObject({ correct: 6, voted: 8, unanswered: 2 });
    // la copie n'est envoyée qu'à son propriétaire : jamais celles des autres
    expect(JSON.stringify(got[0])).not.toContain('"correct":8');
    const sv: any = await screen.snapshot((m) => m.view.kind === 'quiz_reveal');
    expect(sv.view.verdicts).toHaveLength(10);
    expect(sv.view.verdicts[3]).toMatchObject({ expected: 'non_fiable', fromAddress: 'contact@cabinet-aIto.example' });
    expect(sv.view.verdicts[0].votes.total).toBe(3);
    await cmd(t, id, 'detail', { detail: 'pair_03_04' });
    expect(((await screen.snapshot()) as any).view.detail).toBe('pair_03_04');
    // participant arrivé après le quiz : corrigé seul
    const newcomer = await participant(t, code);
    expect(newcomer.last.view.kind).toBe('quiz_copy');
    expect(newcomer.last.view.copy).toBeNull();
    [perfect, allGreen, allRed, late, screen, newcomer].forEach((c) => c.close());
  });
});

describe('Sondages d’habitudes', () => {
  it('0, 4 puis 5 réponses ; agrégats seuls après clôture définitive ; pas de réouverture', async () => {
    const { id, code, key } = await openSession(t);
    const screen = new Client(t.wsUrl, { type: 'hello', role: 'screen', code, key });
    await screen.connect();
    const people = await Promise.all(Array.from({ length: 5 }, () => participant(t, code)));
    // Q1 : zéro réponse
    await goToStep(id, 'pwd_q1');
    await cmd(t, id, 'open_vote');
    await cmd(t, id, 'close_vote');
    await cmd(t, id, 'next');
    // Q2 : quatre réponses
    await cmd(t, id, 'open_vote');
    let rid = t.app.store.latestRound(id, 'pwd_q2')!.public_id;
    for (const p of people.slice(0, 4)) await p.vote(rid, 'memoire');
    await cmd(t, id, 'close_vote');
    await cmd(t, id, 'next');
    // Q3 : cinq réponses dont « je préfère ne pas répondre »
    await cmd(t, id, 'open_vote');
    rid = t.app.store.latestRound(id, 'pwd_q3')!.public_id;
    for (const [i, p] of people.entries()) await p.vote(rid, i < 2 ? 'np' : 'plusieurs');
    await cmd(t, id, 'close_vote');
    await cmd(t, id, 'next'); // → résultats Q1
    const r1: any = await screen.snapshot((m) => m.view.kind === 'bars');
    expect(r1.view.result.masked).toBe(true);
    expect(r1.view.note).toBe('Pas assez de réponses pour un résultat collectif');
    await cmd(t, id, 'next');
    const r2: any = await screen.snapshot((m) => m.view.kind === 'bars' && m.view.title.includes('2 sur 3'));
    expect(r2.view.result.masked).toBe(true);
    expect(JSON.stringify(r2.view.result)).not.toContain('memoire');
    await cmd(t, id, 'next');
    const r3: any = await screen.snapshot((m) => m.view.kind === 'bars' && m.view.title.includes('3 sur 3'));
    expect(r3.view.result.total).toBe(5);
    expect(r3.view.result.rows.find((r: any) => r.id === 'np')).toMatchObject({ count: 2, pct: 40, preferNot: true });
    // plus aucun vote individuel pour ces sondages
    const q3 = t.app.store.latestRound(id, 'pwd_q3')!;
    expect(q3.status).toBe('aggregated');
    expect((t.app.db.prepare('SELECT COUNT(*) n FROM votes WHERE round_id = ?').get(q3.id) as any).n).toBe(0);
    // export : distributions masquées sous 5, aucune donnée individuelle
    const csv = await api(t, 'GET', `/api/regie/sessions/${id}/export.csv`);
    expect(csv.text).toContain('masqué (<5)');
    expect(csv.text).not.toMatch(/token|participant|jeton/i);
    // retour en arrière : aucun vote rouvert, réouverture interdite
    await cmd(t, id, 'goto', { index: stepIndex(id, 'pwd_q3') });
    const reopen = await api(t, 'POST', `/api/regie/sessions/${id}/command`, { cmd: 'reopen', confirmed: true });
    expect(reopen.status).toBe(409);
    expect(t.app.store.latestRound(id, 'pwd_q3')!.status).toBe('aggregated');
    people.forEach((p) => p.close()); screen.close();
  });
});

describe('RIB avant / après', () => {
  it('deux tours indépendants, aucun préremplissage, comparatif', async () => {
    const { id, code, key } = await openSession(t);
    const screen = new Client(t.wsUrl, { type: 'hello', role: 'screen', code, key });
    await screen.connect();
    const p = await participant(t, code);
    await goToStep(id, 'rib_vote1');
    await cmd(t, id, 'open_vote');
    const v1: any = await p.snapshot((m) => m.view.kind === 'vote' && m.view.status === 'open');
    expect(JSON.stringify(v1)).not.toMatch(/deepfake|faux RIB|voix modifiée/i);
    await p.vote(v1.view.roundId, 'A');
    await cmd(t, id, 'close_vote');
    await wait(50);
    expect(screen.last.view.kind).toBe('vote'); // pas de répartition au premier tour
    await cmd(t, id, 'next'); await cmd(t, id, 'next');
    await cmd(t, id, 'open_vote');
    const v2: any = await p.snapshot((m) => m.view.kind === 'vote' && m.view.status === 'open' && m.view.roundId !== v1.view.roundId);
    expect(v2.mine).toBeNull();
    await p.vote(v2.view.roundId, 'C');
    await cmd(t, id, 'close_vote');
    // premier tour figé
    const r1 = t.app.store.latestRound(id, 'rib_vote1')!;
    expect(t.app.store.counts(r1)).toEqual({ A: 1 });
    await cmd(t, id, 'next');
    const cmp: any = await screen.snapshot((m) => m.view.kind === 'rib_compare');
    expect(cmp.view.data.before.total).toBe(1);
    expect(cmp.view.data.after.total).toBe(1);
    expect(cmp.view.data.deltaPoints).toBe(100);
    // le premier tour ne peut plus être rouvert après le second
    await cmd(t, id, 'goto', { index: stepIndex(id, 'rib_vote1') });
    const re = await api(t, 'POST', `/api/regie/sessions/${id}/command`, { cmd: 'reopen', confirmed: true });
    expect(re.status).toBe(409);
    p.close(); screen.close();
  });
});

describe('Conduite et fin', () => {
  it('confirmations, terminer, fermer la séance', async () => {
    const { id, code } = await openSession(t);
    const p = await participant(t, code);
    await goToStep(id, 'vote_accueil');
    // sauter un vote demande confirmation
    const skip = await api(t, 'POST', `/api/regie/sessions/${id}/command`, { cmd: 'next' });
    expect(skip.json.needConfirm).toBe(true);
    const fin = await api(t, 'POST', `/api/regie/sessions/${id}/command`, { cmd: 'finish' });
    expect(fin.json.needConfirm).toBe(true);
    await cmd(t, id, 'finish', {}, true);
    const end: any = await p.snapshot((m) => m.view.kind === 'card' && m.view.ended);
    expect(end.view.contact).toBeTruthy();
    expect(end.phase).toBe('fin');
    const close = await api(t, 'POST', `/api/regie/sessions/${id}/close`, { confirmed: true });
    expect(close.status).toBe(200);
    await p.snapshot((m) => m.view.kind === 'closed');
    expect(t.app.store.participantsCount(id)).toBe(0);
    p.close();
  });
  it('contenus figés à l’ouverture ; duplication sans vote antérieur ; suppression confirmée', async () => {
    const { id, code } = await openSession(t);
    const put = await api(t, 'PUT', `/api/regie/sessions/${id}/content`, t.app.store.get(id)!.content);
    expect(put.status).toBe(409);
    await goToStep(id, 'vote_accueil');
    await cmd(t, id, 'open_vote');
    const p = await participant(t, code);
    await p.vote(p.last.view.roundId, 'oui');
    const dup = await api(t, 'POST', `/api/regie/sessions/${id}/duplicate`);
    const copy = t.app.store.get(dup.json.id)!;
    expect(copy.code).not.toBe(code);
    expect(copy.content_frozen).toBe(0);
    expect(t.app.store.roundsFor(copy.id)).toHaveLength(0);
    const del1 = await api(t, 'DELETE', `/api/regie/sessions/${copy.id}`, {});
    expect(del1.json.needConfirm).toBe(true);
    const del2 = await api(t, 'DELETE', `/api/regie/sessions/${copy.id}`, { confirmCode: copy.code });
    expect(del2.status).toBe(200);
    p.close();
  });
  it('QR : SVG et PNG générés localement avec l’URL publique uniquement', async () => {
    const { id, code } = await openSession(t);
    const svg = await api(t, 'GET', `/api/regie/sessions/${id}/qr.svg`);
    expect(svg.text).toMatch(/^<svg/);
    const png = await fetch(`${t.base}/api/regie/sessions/${id}/qr.png`, { headers: { cookie: t.cookie } });
    expect(png.headers.get('content-type')).toBe('image/png');
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
  });
});

describe('Production', () => {
  it('refuse une adresse locale comme QR de production', async () => {
    const prod = await startServer({ APP_MODE: 'production', PUBLIC_BASE_URL: 'http://localhost:3000' });
    const { json } = await api(prod, 'POST', '/api/regie/sessions', { title: 'P' });
    const r = await api(prod, 'GET', `/api/regie/sessions/${json.id}/qr.svg`);
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/https|locale/);
    await prod.app.close();
  });
});
