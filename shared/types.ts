// Types partagés entre le serveur et les interfaces.
// Ce fichier ne contient AUCUNE donnée : seulement des formes de messages.
// Les contenus (mails, corrigés, notes de régie) vivent uniquement côté serveur.

export type Tone = 'good' | 'bad' | 'neutral';

export interface PublicOption {
  id: string;
  label: string;
  tone?: Tone; // vert / rouge uniquement pour le jugement des mails
  preferNot?: boolean; // « Je préfère ne pas répondre » (affiché à part)
}

export interface PublicMail {
  id: string;
  index: number; // 1..10
  total: number; // 10
  mailboxLabel: string; // « Boîte Gmail de Louis »
  known: string; // « Ce que vous savez déjà »
  fromName: string;
  fromAddress: string;
  dateLabel: string;
  subject: string;
  body: string;
}

export interface SessionPublic {
  code: string;
  title: string;
  city: string;
  client: string;
  date: string; // AAAA-MM-JJ
  accent: string;
  logo: string | null; // data URL ou null => logo texte
  demo: boolean;
  rehearsal: boolean;
  status: SessionStatus;
}

export type SessionStatus = 'draft' | 'ready' | 'open' | 'closed' | 'archived';

/** Phase lisible de la séance (exigence : accueil, scène, vote ouvert, vote clos, révélation, pause, fin). */
export type Phase = 'accueil' | 'scene' | 'vote_ouvert' | 'vote_clos' | 'revelation' | 'pause' | 'fin';

export interface BarRow {
  id: string;
  label: string;
  count: number;
  pct: number; // 0..100, arrondi à l'unité
  preferNot?: boolean;
  tone?: Tone;
  expected?: boolean; // réponse attendue (après révélation uniquement)
}

export interface BarsResult {
  total: number;
  rows: BarRow[];
  /** true si le résultat est masqué (moins de 5 réponses à un sondage d'habitudes) */
  masked?: boolean;
}

export interface RibComparison {
  question: string;
  before: BarsResult;
  after: BarsResult;
  labels: { before: string; after: string };
  expectedId: string;
  expectedLabel: string;
  /** écart en points sur la bonne réponse, null si un tour n'a aucun vote */
  deltaPoints: number | null;
  correction: string;
}

export interface QuizVerdict {
  id: string;
  index: number;
  shortSubject: string;
  subject: string;
  fromName: string;
  fromAddress: string;
  mailboxLabel: string;
  expected: 'fiable' | 'non_fiable';
  correction: string;
  clue: string;
  votes: BarsResult; // vote du public
}

export interface QuizCopyItem {
  id: string;
  index: number;
  shortSubject: string;
  fromAddress: string;
  expected: 'fiable' | 'non_fiable';
  mine: 'fiable' | 'non_fiable' | null;
  correct: boolean;
  correction: string;
  clue: string;
}

export interface QuizCopy {
  correct: number;
  voted: number;
  unanswered: number;
  items: QuizCopyItem[];
}

// ---------- Vue téléphone ----------
export type PhoneView =
  | { kind: 'not_open' }
  | { kind: 'closed' }
  | { kind: 'waiting'; line1: string; line2: string; title: string }
  | { kind: 'message'; title: string; lines: string[]; list?: boolean }
  | {
      kind: 'vote';
      roundId: string;
      title: string;
      status: 'open' | 'closed';
      question: string;
      intro?: string;
      options: PublicOption[];
      mail?: PublicMail;
      afterClose: string; // « En attente du prochain mail », etc.
      voteZone: 'mail' | 'poll';
    }
  | { kind: 'quiz_copy'; title: string; copy: QuizCopy | null; allItems: QuizCopyItem[] }
  | { kind: 'card'; title: string; work: string[]; home: string[]; showContact: boolean; contact: string | null; ended: boolean; thanks?: string };

// ---------- Vue projection ----------
export type ScreenView =
  | { kind: 'not_open' }
  | { kind: 'closed' }
  | { kind: 'welcome'; url: string; urlShort: string; code: string; qrOnly?: boolean }
  | { kind: 'neutral'; black: boolean; text?: string; media?: string | null }
  | { kind: 'message'; title: string; lines: string[]; list?: boolean }
  | { kind: 'vote'; title: string; question: string; mail?: PublicMail; count: number; status: 'idle' | 'open' | 'closed' }
  | { kind: 'bars'; title: string; question: string; result: BarsResult; note?: string }
  | { kind: 'quiz_reveal'; detail: string; verdicts: QuizVerdict[] }
  | { kind: 'rib_compare'; title: string; data: RibComparison }
  | { kind: 'timeline'; title: string; items: { label: string; text: string }[]; shown: number }
  | { kind: 'end'; title: string; lines: string[] };

export interface MySelection {
  roundId: string;
  choice: string;
}

// ---------- Messages temps réel ----------
export type ServerMsg =
  | { type: 'snapshot'; version: number; session: SessionPublic; phase: Phase; view: PhoneView | ScreenView; mine?: MySelection | null; qr?: { url: string; code: string } | null }
  | { type: 'count'; version: number; count: number }
  | { type: 'vote_ack'; reqId: string; roundId: string; ok: true; choice: string }
  | { type: 'vote_ack'; reqId: string; roundId: string; ok: false; reason: 'closed' | 'stale' | 'invalid' | 'not_member' }
  | { type: 'regie'; data: unknown }
  | { type: 'error'; message: string; code?: string };

export type ClientMsg =
  | { type: 'hello'; role: 'participant'; code: string; token: string }
  | { type: 'hello'; role: 'screen'; code: string; key: string }
  | { type: 'hello'; role: 'regie'; sessionId: number }
  | { type: 'vote'; reqId: string; roundId: string; choice: string }
  | { type: 'ping' };
