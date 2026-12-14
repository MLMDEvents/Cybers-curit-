// Construction des vues publiques. C'est ICI que se décide ce qui sort du serveur :
// aucun corrigé, aucune note ni aucun repère de régie n'est inclus avant le moment prévu.
import type { Phase, PhoneView, PublicMail, PublicOption, QuizVerdict, ScreenView } from '../shared/types.js';
import type { Content, MailContent, PollContent, StepContent } from './content/types.js';
import type { RoundRow, Session, Store } from './store.js';
import { buildBars, mailBars, quizCopy, ribComparison } from './stats.js';

export interface ResolvedItem {
  type: 'mail' | 'poll';
  mail?: MailContent;
  poll?: PollContent;
  kind: RoundRow['kind'];
  options: PublicOption[];
  question: string;
  title: string;
  durationSec: number;
}

export function resolveVote(content: Content, step: StepContent): ResolvedItem | null {
  if (step.kind !== 'vote' || !step.ref) return null;
  const [type, id] = step.ref.split(':');
  if (type === 'mail') {
    const idx = content.mails.findIndex((m) => m.id === id);
    const mail = content.mails[idx];
    if (!mail) return null;
    return {
      type: 'mail', mail, kind: 'quiz', question: content.texts.mailQuestion,
      title: `Mail ${mail.id} sur ${String(content.mails.length).padStart(2, '0')}`,
      // Toujours le même ordre : vert à gauche, rouge à droite.
      options: [ { id: 'fiable', label: 'Fiable', tone: 'good' }, { id: 'non_fiable', label: 'Non fiable', tone: 'bad' } ],
      durationSec: mail.durationSec,
    };
  }
  const poll = content.polls.find((p) => p.id === id);
  if (!poll) return null;
  return {
    type: 'poll', poll, kind: poll.kind, question: poll.question, title: poll.title,
    options: poll.options.map((o) => ({ id: o.id, label: o.label, preferNot: o.preferNot || undefined })),
    durationSec: poll.durationSec,
  };
}

export function publicMail(content: Content, mail: MailContent): PublicMail {
  // Liste blanche explicite : verdict, corrigé et indice ne sont jamais copiés ici.
  return {
    id: mail.id,
    index: content.mails.indexOf(mail) + 1,
    total: content.mails.length,
    mailboxLabel: mail.mailboxLabel,
    known: mail.known,
    fromName: mail.fromName,
    fromAddress: mail.fromAddress,
    dateLabel: mail.dateLabel,
    subject: mail.subject,
    body: mail.body,
  };
}

export function phaseOf(store: Store, s: Session): Phase {
  const st = s.state;
  if (!st.started) return 'accueil';
  if (st.paused) return 'pause';
  const step = s.content.conduct[st.stepIndex];
  if (!step) return 'accueil';
  switch (step.kind) {
    case 'welcome': return 'accueil';
    case 'end': return 'fin';
    case 'vote': {
      const r = store.latestRound(s.id, step.id);
      if (!r) return 'scene';
      if (r.status === 'open') return 'vote_ouvert';
      if (r.status === 'revealed') return 'revelation';
      return 'vote_clos';
    }
    case 'quiz_reveal': return isRevealed(store, s, step) ? 'revelation' : 'scene';
    case 'poll_results':
    case 'rib_compare': return 'revelation';
    default: return 'scene';
  }
}

/** La correction du quiz est-elle révélée ? (étape de correction marquée révélée) */
export function isRevealed(store: Store, s: Session, step: StepContent): boolean {
  return !!s.state.revealed?.[step.id];
}

function waiting(s: Session): PhoneView {
  return { kind: 'waiting', title: s.title, line1: s.content.texts.waitingLook, line2: s.content.texts.waitingNext };
}

function contactText(s: Session): string {
  return s.report_contact.trim() || s.content.texts.contactFallback;
}

export interface PreviewOpts {
  /** aperçu régie : simule l'étape comme si elle était diffusée et ouverte */
  preview?: boolean;
  stepIndex?: number;
}

/** Vue téléphone commune (sans données personnelles). Les champs personnels sont ajoutés par personalize(). */
export function phoneView(store: Store, s: Session, opts: PreviewOpts = {}): PhoneView {
  if (!opts.preview) {
    if (s.status === 'closed' || s.status === 'archived') return { kind: 'closed' };
    if (s.status !== 'open') return { kind: 'not_open' };
    if (!s.state.started || s.state.paused) return waiting(s);
  }
  const step = s.content.conduct[opts.stepIndex ?? s.state.stepIndex];
  if (!step) return waiting(s);
  const c = s.content;
  switch (step.kind) {
    case 'message': {
      const lines = step.show === 'gestures' ? c.gestures : step.phoneLines ?? [];
      return { kind: 'message', title: step.phoneTitle ?? step.title, lines, list: step.show === 'gestures' || undefined };
    }
    case 'vote': {
      const item = resolveVote(c, step);
      if (!item) return waiting(s);
      const round = opts.preview ? null : store.latestRound(s.id, step.id);
      if (!opts.preview && (!round || round.status === 'aggregated')) return waiting(s);
      const isLastMail = item.mail && c.mails.indexOf(item.mail) === c.mails.length - 1;
      return {
        kind: 'vote',
        roundId: round?.public_id ?? 'apercu',
        title: item.title,
        status: !round || round.status === 'open' ? 'open' : 'closed',
        question: item.question,
        intro: item.poll?.intro,
        options: item.options,
        mail: item.mail ? publicMail(c, item.mail) : undefined,
        afterClose: item.mail ? (isLastMail ? c.texts.waitAfterLastMail : c.texts.waitAfterMail) : c.texts.waitAfterPoll,
        voteZone: item.mail ? 'mail' : 'poll',
      };
    }
    case 'quiz_reveal': {
      if (!opts.preview && !isRevealed(store, s, step)) return waiting(s);
      return { kind: 'quiz_copy', title: 'Correction des dix mails', copy: null, allItems: quizCopy(c.mails, {}).items };
    }
    case 'card':
    case 'contact':
    case 'end':
      return {
        kind: 'card', title: c.texts.cardTitle, work: c.card.work, home: c.card.home,
        showContact: step.kind !== 'card', contact: step.kind !== 'card' ? contactText(s) : null,
        ended: step.kind === 'end', thanks: step.kind === 'end' ? c.texts.thanks : undefined,
      };
    default:
      return waiting(s);
  }
}

/** Ajoute à la vue commune les seules données propres au participant : son choix et sa copie corrigée. */
export function personalize(store: Store, s: Session, view: PhoneView, participantId: number): { view: PhoneView; mine: { roundId: string; choice: string } | null } {
  if (view.kind === 'vote') {
    const round = store.roundByPublicId(view.roundId);
    const choice = round && round.session_id === s.id ? store.myVote(round.id, participantId) : undefined;
    return { view, mine: choice ? { roundId: view.roundId, choice } : null };
  }
  if (view.kind === 'quiz_copy') {
    const mine = store.myQuizVotes(s.id, participantId);
    const copy = quizCopy(s.content.mails, mine);
    return { view: { ...view, copy: copy.voted ? copy : null }, mine: null };
  }
  return { view, mine: null };
}

export function screenView(store: Store, s: Session, publicUrl: string, opts: PreviewOpts = {}): ScreenView {
  const welcome: ScreenView = { kind: 'welcome', url: `${publicUrl}/s/${s.code}`, urlShort: publicUrl.replace(/^https?:\/\//, ''), code: s.code };
  if (!opts.preview) {
    if (s.status === 'closed' || s.status === 'archived') return { kind: 'closed' };
    if (s.status !== 'open') return { kind: 'not_open' };
    if (s.state.qr) return { ...welcome, qrOnly: true } as ScreenView;
    if (!s.state.started) return welcome;
    if (s.state.paused) return { kind: 'neutral', black: true };
  }
  const step = s.content.conduct[opts.stepIndex ?? s.state.stepIndex];
  if (!step) return welcome;
  const c = s.content;
  switch (step.kind) {
    case 'welcome': return welcome;
    case 'scene': return { kind: 'neutral', black: step.screenMode !== 'neutral', text: step.screenLines?.join('\n'), media: step.media ?? null };
    case 'message': {
      const lines = step.show === 'gestures' ? c.gestures : step.screenLines ?? [];
      return { kind: 'message', title: step.screenTitle ?? step.title, lines, list: step.show === 'gestures' || undefined };
    }
    case 'vote': {
      const item = resolveVote(c, step)!;
      const round = opts.preview ? undefined : store.latestRound(s.id, step.id);
      if (round?.status === 'revealed' && item.poll) {
        return { kind: 'bars', title: item.title, question: item.question, result: buildBars(item.poll.options, store.counts(round)) };
      }
      return {
        kind: 'vote', title: item.title, question: item.question,
        mail: item.mail ? publicMail(c, item.mail) : undefined,
        count: round ? store.total(round) : 0,
        status: !round ? 'idle' : round.status === 'open' ? 'open' : 'closed',
      };
    }
    case 'quiz_reveal': {
      if (!opts.preview && !isRevealed(store, s, step)) return { kind: 'message', title: 'Correction collective', lines: ['Les dix votes sont clos.'] };
      return { kind: 'quiz_reveal', detail: s.state.detail || 'overview', verdicts: quizVerdicts(store, s) };
    }
    case 'poll_results': {
      const poll = c.polls.find((p) => p.id === step.ref)!;
      const stepId = c.conduct.find((x) => x.ref === `poll:${poll.id}`)?.id;
      const round = stepId ? store.latestRound(s.id, stepId) : undefined;
      const result = buildBars(poll.options, round ? store.counts(round) : {}, { habit: true });
      return { kind: 'bars', title: poll.title, question: poll.question, result, note: result.masked ? c.texts.insufficient : undefined };
    }
    case 'rib_compare': {
      const [a, b] = c.rib.rounds.map((pid) => {
        const st = c.conduct.find((x) => x.ref === `poll:${pid}`);
        const r = st ? store.latestRound(s.id, st.id) : undefined;
        return r ? store.counts(r) : {};
      });
      return { kind: 'rib_compare', title: 'Avant / après', data: ribComparison(c, a, b) };
    }
    case 'timeline':
      return { kind: 'timeline', title: 'Les cinq décisions', items: c.timeline, shown: opts.preview ? c.timeline.length : s.state.timeline };
    case 'card':
      return { kind: 'message', title: step.screenTitle ?? c.texts.cardTitle, lines: step.screenLines ?? [] };
    case 'contact':
      return { kind: 'message', title: 'En cas de doute, contactez', lines: [contactText(s), 'Questions'] };
    case 'end':
      return { kind: 'end', title: 'Merci', lines: [c.texts.thanks] };
  }
}

export function quizVerdicts(store: Store, s: Session): QuizVerdict[] {
  return s.content.mails.map((m, i) => {
    const step = s.content.conduct.find((x) => x.ref === `mail:${m.id}`);
    const round = step ? store.latestRound(s.id, step.id) : undefined;
    return {
      id: m.id, index: i + 1, shortSubject: m.shortSubject, subject: m.subject, fromName: m.fromName,
      fromAddress: m.fromAddress, mailboxLabel: m.mailboxLabel, expected: m.verdict,
      correction: m.correction, clue: m.clue, votes: mailBars(round ? store.counts(round) : {}, m.verdict),
    };
  });
}
