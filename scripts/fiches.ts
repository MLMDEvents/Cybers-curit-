// Génère les fiches imprimables de secours à partir des contenus de démonstration :
//  - docs/secours/fiche-public.html : les dix messages SANS corrigé (à projeter ou imprimer)
//  - docs/secours/fiche-animateur.html : version animateur AVEC réponses (ne pas distribuer)
//  - config/contenus-demo.json : la configuration de démonstration (modifiable puis collable en régie)
import fs from 'node:fs';
import { defaultContent } from '../server/content/defaultContent.js';

const c = defaultContent();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const css = `body{font-family:system-ui,Arial,sans-serif;color:#111;max-width:800px;margin:2rem auto;padding:0 1rem;font-size:15px}
h1{font-size:22px}h2{font-size:17px;margin:0 0 .3rem}.mail{border:1px solid #999;border-radius:8px;padding:.8rem 1rem;margin:0 0 1rem;page-break-inside:avoid}
.known{background:#fff6cc;border:1px dashed #a80;padding:.4rem .6rem;border-radius:6px;margin:.4rem 0}.addr{font-family:'DejaVu Sans Mono',Consolas,monospace;font-size:17px}
.meta{color:#444}.ans{border-top:2px solid #111;margin-top:.5rem;padding-top:.4rem}.sim{font-weight:700;color:#555;font-size:12px;text-transform:uppercase}
.warn{background:#fde2e2;border:2px solid #a00;padding:.5rem;font-weight:700}@media print{.mail{break-inside:avoid}}`;

function page(withAnswers: boolean) {
  const mails = c.mails.map((m) => `<section class="mail"><div class="sim">Simulation pédagogique · ${esc(m.mailboxLabel)}</div>
<h2>Mail ${m.id} sur 10 — ${esc(m.subject)}</h2>
<div class="known"><strong>Ce que vous savez déjà :</strong> ${esc(m.known)}</div>
<div class="meta">${esc(m.dateLabel)} · De : ${esc(m.fromName)} · <span class="addr">${esc(m.fromAddress)}</span> · À moi</div>
<p>${esc(m.body)}</p>
${withAnswers ? `<div class="ans"><strong>${m.verdict === 'fiable' ? '✓ FIABLE' : '✕ NON FIABLE'}</strong> — ${esc(m.correction)}<br><em>Indice décisif :</em> ${esc(m.clue)}</div>` : '<p><strong>Carton vert ✓ Fiable · Carton rouge ✕ Non fiable</strong></p>'}
</section>`).join('\n');
  const rib = c.polls.find((p) => p.id === 'rib_1')!;
  const extra = withAnswers ? `
<h1>Déroulé de secours (sans connexion)</h1>
<ul>
<li>Projeter les captures conservées localement. Le public lève un carton vert ✓ ou rouge ✕ pour chaque mail. Compter approximativement à voix haute.</li>
<li>Mots de passe : demander ce que le public <strong>conseillerait au personnage</strong>. Ne pas interroger les habitudes personnelles à main levée.</li>
<li>RIB : question « ${esc(rib.question)} » — choix ${rib.options.map((o) => esc(o.label)).join(' / ')}. Noter les deux séries de totaux :
  <br>Avant : A ____ B ____ C ____ &nbsp;&nbsp; Après : A ____ B ____ C ____</li>
<li>Réponse attendue RIB : ${esc(c.rib.answer)}. ${esc(c.rib.correction)}</li>
<li>Ne jamais saisir ces résultats papier dans l’application : ils ne doivent pas être mélangés aux résultats numériques.</li>
</ul>` : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${withAnswers ? 'Fiche ANIMATEUR — avec réponses' : 'Fiche de secours — dix mails'}</title><style>${css}</style></head><body>
<h1>MLMD Events · « Et si c’était vous ? » — ${withAnswers ? 'Version ANIMATEUR (avec réponses)' : 'Dix mails, deux intrus'}</h1>
${withAnswers ? '<p class="warn">Document réservé à l’équipe. Ne pas distribuer ni projeter.</p>' : '<p>Simulation pédagogique : toutes les adresses sont fictives. Pour chaque mail, jugez indépendamment.</p>'}
${mails}${extra}</body></html>`;
}

fs.mkdirSync('docs/secours', { recursive: true });
fs.mkdirSync('config', { recursive: true });
fs.writeFileSync('docs/secours/fiche-public.html', page(false));
fs.writeFileSync('docs/secours/fiche-animateur.html', page(true));
fs.writeFileSync('config/contenus-demo.json', JSON.stringify(c, null, 2));
console.log('Fiches générées dans docs/secours/ et configuration dans config/contenus-demo.json');
