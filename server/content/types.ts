// Modèle de contenu d'une séance. Ces données restent côté serveur :
// les corrigés, notes et repères de régie ne sont jamais envoyés au public
// avant le moment prévu (voir server/views.ts).

export type Verdict = 'fiable' | 'non_fiable';

export interface MailContent {
  id: string; // « 01 » … « 10 »
  mailbox: 'louis' | 'camille';
  mailboxLabel: string;
  dateLabel: string;
  known: string;
  fromName: string;
  fromAddress: string;
  subject: string;
  shortSubject: string;
  body: string;
  verdict: Verdict; // PRIVÉ jusqu'à la révélation
  correction: string; // PRIVÉ
  clue: string; // PRIVÉ — indice décisif
  durationSec: number;
}

export interface PollOptionContent {
  id: string;
  label: string;
  preferNot?: boolean;
}

export interface PollContent {
  id: string;
  kind: 'trial' | 'habit' | 'rib';
  title: string; // titre court affiché en haut
  question: string;
  intro?: string;
  options: PollOptionContent[];
  durationSec: number;
}

export type StepKind =
  | 'welcome'
  | 'scene'
  | 'message'
  | 'vote'
  | 'quiz_reveal'
  | 'poll_results'
  | 'rib_compare'
  | 'timeline'
  | 'card'
  | 'contact'
  | 'end';

export interface StepContent {
  id: string;
  time: string; // « 00:35 » horaire indicatif
  title: string;
  kind: StepKind;
  /** vote : id de mail (« mail:04 ») ou de sondage (« poll:pwd_format ») ; résultats : id de sondage */
  ref?: string;
  phoneTitle?: string;
  phoneLines?: string[];
  screenTitle?: string;
  screenLines?: string[];
  screenMode?: 'black' | 'neutral';
  /** média local optionnel, projection seulement (nom de fichier dans MEDIA_DIR) */
  media?: string;
  /** repère de lancement — visible uniquement en régie */
  cue?: string;
  /** note réservée à l'animateur — visible uniquement en régie */
  note?: string;
  /** un vote d'essai peut être révélé à la demande */
  revealable?: boolean;
  /** message : afficher les trois gestes */
  show?: 'gestures';
}

export interface Content {
  version: 1;
  texts: {
    welcomeNote: string;
    waitingLook: string;
    waitingNext: string;
    mailQuestion: string;
    waitAfterMail: string;
    waitAfterLastMail: string;
    waitAfterPoll: string;
    contactFallback: string;
    thanks: string;
    cardTitle: string;
    insufficient: string;
  };
  mails: MailContent[];
  polls: PollContent[];
  rib: { rounds: [string, string]; labels: [string, string]; answer: string; correction: string };
  gestures: string[];
  timeline: { label: string; text: string }[];
  card: { work: string[]; home: string[] };
  conduct: StepContent[];
}
