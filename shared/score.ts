import type { QuizCopy } from './types.js';

/** Phrase de score personnel, ex. « 6 bonnes réponses sur 8 votes, 2 sans réponse ». */
export function scoreSentence(c: QuizCopy): string {
  const total = c.items.length;
  if (c.voted === 0) return 'Vous n’avez pas voté pendant le quiz. Voici le corrigé.';
  const s = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  if (c.voted === total) return `${s(c.correct, 'bonne réponse', 'bonnes réponses')} sur ${total}`;
  return `${s(c.correct, 'bonne réponse', 'bonnes réponses')} sur ${s(c.voted, 'vote', 'votes')}, ${c.unanswered} sans réponse`;
}

/** Épelle une adresse caractère par caractère, de façon identique pour toutes les adresses. */
export function spellChar(ch: string): string {
  if (/[a-z]/.test(ch)) return `${ch} minuscule`;
  if (/[A-Z]/.test(ch)) return `${ch} majuscule`;
  if (/[0-9]/.test(ch)) return `chiffre ${ch}`;
  const names: Record<string, string> = { '@': 'arobase', '.': 'point', '-': 'tiret', _: 'tiret bas', '+': 'plus' };
  return names[ch] ?? ch;
}
