// Export CSV des résultats AGRÉGÉS par séance et par question. Aucune donnée individuelle.
import type { Session, Store } from './store.js';
import { PRIVACY_MIN, pct } from './stats.js';
import { resolveVote } from './views.js';

const esc = (v: unknown) => {
  const s = String(v ?? '');
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function exportCsv(store: Store, s: Session): string {
  const lines: string[][] = [];
  lines.push(['seance', 'ville', 'date', 'client', 'repetition', 'etape', 'question', 'tour', 'statut', 'choix', 'reponse_attendue', 'nombre', 'pourcentage', 'total_question']);
  for (const step of s.content.conduct) {
    if (step.kind !== 'vote') continue;
    const item = resolveVote(s.content, step);
    if (!item) continue;
    const rounds = store.roundsFor(s.id).filter((r) => r.step_id === step.id);
    for (const r of rounds) {
      const counts = store.counts(r);
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      const masked = item.kind === 'habit' && total < PRIVACY_MIN;
      const question = item.mail ? `Mail ${item.mail.id} — ${item.mail.subject}` : item.question;
      for (const o of item.options) {
        const expected = item.mail ? (item.mail.verdict === o.id ? 'oui' : 'non') : item.kind === 'rib' ? (s.content.rib.answer === o.id ? 'oui' : 'non') : '';
        lines.push([
          s.code, s.city, s.date, s.client, s.rehearsal ? 'oui' : 'non', step.id, question, String(r.attempt), r.status, o.label, expected,
          masked ? 'masqué (<5)' : String(counts[o.id] ?? 0),
          masked ? 'masqué (<5)' : String(pct(counts[o.id] ?? 0, total)).replace('.', ','),
          String(total),
        ]);
      }
    }
  }
  // BOM pour une ouverture correcte des accents dans Excel ; séparateur « ; » (usage français).
  return '﻿' + lines.map((l) => l.map(esc).join(';')).join('\r\n') + '\r\n';
}
