// Parcours visuel automatisé : régie + téléphone (320 et 390 px) + projection 16:9.
// Usage : node scripts/ui-check.mjs http://localhost:3100 /tmp/shots   (serveur en mode démo lancé)
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:3100';
const OUT = process.argv[3] || './captures';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const errors = [];
const watch = (p, name) => { p.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`)); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); };

const regieCtx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const regie = await regieCtx.newPage(); watch(regie, 'regie');
await regie.goto(`${BASE}/regie`);
await regie.screenshot({ path: `${OUT}/01-regie-connexion.png` });
await regie.fill('input[autocomplete=username]', 'regie');
await regie.fill('input[type=password]', 'demo-regie');
await regie.click('button:has-text("Se connecter")');
await regie.waitForSelector('text=Séances');
const list = await (await regieCtx.request.get(`${BASE}/api/regie/sessions`)).json();
const id = list.find((s) => s.code === 'ESVDEM').id;
const data = await (await regieCtx.request.get(`${BASE}/api/regie/sessions/${id}`)).json();
const cmd = async (c, args = {}) => {
  const r = await regieCtx.request.post(`${BASE}/api/regie/sessions/${id}/command`, { headers: { 'x-esv-regie': '1' }, data: { cmd: c, args, confirmed: true } });
  if (!r.ok()) console.log('cmd', c, await r.text());
  await new Promise((r) => setTimeout(r, 400));
};
const idx = (stepId) => data.content.conduct.findIndex((s) => s.id === stepId);

const screenCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const screen = await screenCtx.newPage(); watch(screen, 'ecran');
await screen.goto(data.links.projection.replace(/^https?:\/\/[^/]+/, BASE));
await screen.waitForTimeout(800);
await screen.screenshot({ path: `${OUT}/10-ecran-accueil-qr.png` });

const phones = [];
for (const w of [390, 320]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w === 320 ? 640 : 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage(); watch(p, `tel${w}`);
  await p.goto(`${BASE}/s/ESVDEM`);
  await p.waitForSelector('text=Rejoindre la conférence');
  if (w === 390) await p.screenshot({ path: `${OUT}/20-tel-accueil-${w}.png` });
  await p.click('text=Rejoindre la conférence');
  await p.waitForSelector('text=Levez les yeux vers la scène');
  if (w === 390) await p.screenshot({ path: `${OUT}/21-tel-attente-${w}.png` });
  phones.push({ w, p });
}
const shotPhones = async (name, full = true) => { for (const { w, p } of phones) await p.screenshot({ path: `${OUT}/${name}-${w}.png`, fullPage: full }); };

await regie.goto(`${BASE}/regie?s=${id}`);
await regie.waitForTimeout(800);
await cmd('start');
await cmd('goto', { index: idx('vote_accueil') });
await cmd('open_vote');
await shotPhones('22-tel-vote-essai');
await cmd('close_vote'); await cmd('reveal');
await screen.screenshot({ path: `${OUT}/11-ecran-essai-revele.png` });

await cmd('goto', { index: idx('mail_04') });
await cmd('open_vote');
await regie.waitForTimeout(500);
await regie.screenshot({ path: `${OUT}/02-regie-vote-ouvert.png` });
await shotPhones('23-tel-mail04');
await screen.screenshot({ path: `${OUT}/12-ecran-mail04.png` });
for (const { p } of phones) await p.click('button:has-text("Non fiable")');
await phones[0].p.waitForSelector('text=Réponse enregistrée');
await shotPhones('24-tel-mail04-vote', false);
await phones[1].p.click('text=Agrandir et épeler l’adresse');
await phones[1].p.screenshot({ path: `${OUT}/25-tel-mail04-adresse-agrandie-320.png`, fullPage: true });
await cmd('close_vote');
await shotPhones('26-tel-mail04-clos', false);

await cmd('goto', { index: idx('quiz_correction') });
await cmd('reveal');
await screen.screenshot({ path: `${OUT}/13-ecran-correction.png` });
await phones[0].p.screenshot({ path: `${OUT}/27-tel-copie-corrigee-390.png`, fullPage: true });
await cmd('detail', { detail: 'pair_03_04' });
await screen.screenshot({ path: `${OUT}/14-ecran-paire-03-04.png` });
await cmd('detail', { detail: 'pair_08_09' });
await screen.screenshot({ path: `${OUT}/15-ecran-paire-08-09.png` });
await regie.screenshot({ path: `${OUT}/03-regie-correction.png` });

await cmd('goto', { index: idx('pwd_q1') });
await cmd('open_vote');
await shotPhones('28-tel-sondage-mdp');
await cmd('close_vote');
await cmd('goto', { index: idx('pwd_r1') });
await screen.screenshot({ path: `${OUT}/16-ecran-sondage-masque.png` });
await cmd('goto', { index: idx('pwd_gestes') });
await screen.screenshot({ path: `${OUT}/17-ecran-trois-gestes.png` });

await cmd('goto', { index: idx('rib_vote1') });
await cmd('open_vote');
await shotPhones('29-tel-rib');
for (const { p } of phones) await p.click('text=A — Je transmets');
await cmd('close_vote');
await cmd('goto', { index: idx('rib_vote2') });
await cmd('open_vote');
for (const { p } of phones) await p.click('text=C — Je suspends');
await cmd('close_vote');
await cmd('goto', { index: idx('rib_comparatif') });
await screen.screenshot({ path: `${OUT}/18-ecran-rib-comparatif.png` });

await cmd('goto', { index: idx('jour_j') });
await screen.screenshot({ path: `${OUT}/19-ecran-scene-noir.png` });
await cmd('goto', { index: idx('frise') });
await cmd('timeline_next'); await cmd('timeline_next'); await cmd('timeline_next');
await screen.screenshot({ path: `${OUT}/19b-ecran-frise.png` });
await cmd('goto', { index: idx('contact') });
await phones[0].p.click('text=Verrouiller mon écran');
await phones[0].p.click('text=Activer la double authentification');
await shotPhones('30-tel-fiche');
await regie.screenshot({ path: `${OUT}/04-regie-fin.png` });

// Paysage
await phones[0].p.setViewportSize({ width: 844, height: 390 });
await phones[0].p.screenshot({ path: `${OUT}/31-tel-paysage.png` });

console.log(errors.length ? `Erreurs console :\n${errors.join('\n')}` : 'Aucune erreur console.');
await browser.close();
