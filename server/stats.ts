import type { BarsResult, QuizCopy, QuizCopyItem, RibComparison } from '../shared/types.js';
import type { Content, MailContent, PollOptionContent } from './content/types.js';

/** Seuil de discrétion : sous 5 réponses, pas de résultat collectif pour les sondages d'habitudes. */
export const PRIVACY_MIN = 5;

export function pct(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
}

/** Construit des barres à partir des compteurs. Les pourcentages incluent « Je préfère ne pas répondre ». */
export function buildBars(options: PollOptionContent[], counts: Record<string, number>, opts: { habit?: boolean } = {}): BarsResult {
  const total = options.reduce((s, o) => s + (counts[o.id] ?? 0), 0);
  if (opts.habit && total < PRIVACY_MIN) {
    return { total, rows: [], masked: true };
  }
  return {
    total,
    rows: options.map((o) => ({ id: o.id, label: o.label, count: counts[o.id] ?? 0, pct: pct(counts[o.id] ?? 0, total), preferNot: o.preferNot || undefined })),
  };
}

export function mailBars(counts: Record<string, number>, expected?: 'fiable' | 'non_fiable'): BarsResult {
  const b = buildBars([{ id: 'fiable', label: 'Fiable' }, { id: 'non_fiable', label: 'Non fiable' }], counts);
  b.rows[0].tone = 'good';
  b.rows[1].tone = 'bad';
  if (expected) b.rows.forEach((r) => (r.expected = r.id === expected));
  return b;
}

export function ribComparison(content: Content, before: Record<string, number>, after: Record<string, number>): RibComparison {
  const poll = content.polls.find((p) => p.id === content.rib.rounds[0])!;
  const b = buildBars(poll.options, before);
  const a = buildBars(poll.options, after);
  for (const r of [...b.rows, ...a.rows]) r.expected = r.id === content.rib.answer;
  const expected = poll.options.find((o) => o.id === content.rib.answer)!;
  let delta: number | null = null;
  if (b.total > 0 && a.total > 0) {
    const pb = (before[expected.id] ?? 0) / b.total * 100;
    const pa = (after[expected.id] ?? 0) / a.total * 100;
    delta = Math.round((pa - pb) * 10) / 10;
  }
  return {
    question: poll.question,
    before: b,
    after: a,
    labels: { before: content.rib.labels[0], after: content.rib.labels[1] },
    expectedId: expected.id,
    expectedLabel: expected.label,
    deltaPoints: delta,
    correction: content.rib.correction,
  };
}

/** Copie corrigée personnelle : 1 point par bonne réponse, aucun malus. */
export function quizCopy(mails: MailContent[], mine: Record<string, string | undefined>): QuizCopy {
  const items: QuizCopyItem[] = mails.map((m, i) => {
    const v = mine[m.id];
    const choice = v === 'fiable' || v === 'non_fiable' ? v : null;
    return {
      id: m.id, index: i + 1, shortSubject: m.shortSubject, fromAddress: m.fromAddress,
      expected: m.verdict, mine: choice, correct: choice === m.verdict,
      correction: m.correction, clue: m.clue,
    };
  });
  const voted = items.filter((x) => x.mine).length;
  return { correct: items.filter((x) => x.correct).length, voted, unanswered: items.length - voted, items };
}

export { scoreSentence } from '../shared/score.js';
