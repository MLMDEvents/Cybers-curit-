import type { MySelection, PhoneView, SessionPublic } from '../../../shared/types';
import { scoreSentence } from '../../../shared/score';
import { Known, MailView } from './Mail';
import { MonoQuotes, Verdict } from './Charts';
import { FirstGestureCard } from './FirstGestureCard';

export type Feedback = { roundId: string; kind: 'ok' | 'late' | 'pending' | 'error'; text: string } | null;

interface Props {
  view: PhoneView;
  session: SessionPublic | null;
  mine?: MySelection | null; // choix CONFIRMÉ par le serveur
  pending?: MySelection | null; // choix envoyé, en attente de confirmation
  feedback?: Feedback;
  onVote?: (roundId: string, choice: string) => void;
  preview?: boolean;
  headingRef?: React.Ref<HTMLHeadingElement>;
}

export function PhoneRender({ view, session, mine, pending, feedback, onVote, preview, headingRef }: Props) {
  const h = (text: string) => <h1 ref={headingRef} tabIndex={-1}>{text}</h1>;
  switch (view.kind) {
    case 'not_open':
      return <div className="waiting">{h('La salle n’est pas encore ouverte')}<p className="next">Gardez cette page ouverte : elle s’activera au début de la conférence.</p></div>;
    case 'closed':
      return <div className="waiting">{h('Séance terminée')}<p className="next">Merci de votre participation.</p></div>;
    case 'waiting':
      return (
        <div className="waiting">
          <span className="status-pill">Vous êtes dans la salle</span>
          <h1 ref={headingRef} tabIndex={-1} className="eyes">{view.line1}</h1>
          <p className="next">{view.line2}</p>
        </div>
      );
    case 'message':
      return (
        <div className="msg-lines">
          {h(view.title)}
          {view.list
            ? <ul className="gestures">{view.lines.map((l) => <li key={l}>{l}</li>)}</ul>
            : view.lines.map((l, i) => <p key={i} className="lead">{l}</p>)}
        </div>
      );
    case 'vote': {
      const closed = view.status === 'closed';
      const fb = feedback && feedback.roundId === view.roundId ? feedback : null;
      const confirmed = mine && mine.roundId === view.roundId ? mine.choice : null;
      const sending = pending && pending.roundId === view.roundId ? pending.choice : null;
      const disabled = closed || preview;
      const btn = (o: (typeof view.options)[number]) => {
        const pressed = confirmed === o.id;
        const isPending = !pressed && sending === o.id;
        const common = {
          type: 'button' as const,
          'aria-pressed': pressed,
          disabled,
          onClick: () => onVote?.(view.roundId, o.id),
        };
        if (view.voteZone === 'mail') {
          return (
            <button key={o.id} {...common} className={`vbtn vbtn-${o.tone}${isPending ? ' pending' : ''}`}>
              <span className="sym" aria-hidden="true">{o.tone === 'good' ? '✓' : '✕'}</span>{o.label}
            </button>
          );
        }
        return <button key={o.id} {...common} className={`pbtn${o.preferNot ? ' prefer-not' : ''}${isPending ? ' pending' : ''}`}>{o.label}</button>;
      };
      let status: { cls: string; text: string } | null = null;
      if (fb?.kind === 'late') status = { cls: 'warn', text: fb.text };
      else if (closed) status = { cls: 'info', text: (confirmed ? 'Votre choix est figé. ' : 'Vote clos. ') + view.afterClose };
      else if (fb?.kind === 'error') status = { cls: 'warn', text: fb.text };
      else if (sending && sending !== confirmed) status = { cls: 'info', text: 'Envoi en cours…' };
      else if (confirmed) status = { cls: 'ok', text: 'Réponse enregistrée. Vous pouvez changer d’avis jusqu’à la clôture.' };
      return (
        <div>
          {view.mail ? (
            <>
              <div className="quiz-head">{h(view.title)}</div>
              <div className="progress" aria-hidden="true">{Array.from({ length: view.mail.total }, (_, i) => <span key={i} className={i < view.mail!.index ? 'on' : ''} />)}</div>
              <p className="mailbox-label">{view.mail.mailboxLabel}</p>
              <Known text={view.mail.known} />
              <MailView mail={view.mail} />
            </>
          ) : (
            <>
              {h(view.title)}
              {view.intro && <p className="intro-safe">{view.intro}</p>}
            </>
          )}
          <section className="vote-zone" aria-labelledby="vote-q">
            <div className="brandline">Votre réponse · MLMD Events</div>
            <h2 id="vote-q">{view.question}</h2>
            <div className={view.voteZone === 'mail' ? 'verdict-btns' : 'poll-btns'}>{view.options.map(btn)}</div>
            <p className={`feedback ${status?.cls ?? ''}`} role="status" aria-live="polite">{status?.text ?? ''}</p>
          </section>
        </div>
      );
    }
    case 'quiz_copy': {
      const items = view.copy?.items ?? view.allItems;
      return (
        <div>
          {h(view.title)}
          <div className="score">
            {view.copy ? (
              <>
                <div>Votre score personnel</div>
                <div className="big">{scoreSentence(view.copy)}</div>
                <div>Un point par bonne réponse, aucun malus. Score visible sur votre téléphone uniquement.</div>
              </>
            ) : <div className="big" style={{ fontSize: '1.2rem' }}>Vous n’avez pas voté pendant le quiz. Voici le corrigé.</div>}
          </div>
          <ol className="copy-list">
            {items.map((it) => (
              <li key={it.id} className="copy-item">
                <h3>Mail {it.id} — {it.shortSubject}</h3>
                <div className="addr mono">{it.fromAddress}</div>
                <div>Réponse attendue : <Verdict v={it.expected} />
                  {view.copy && <span className="mine">Votre réponse : {it.mine ? (it.mine === 'fiable' ? 'Fiable' : 'Non fiable') : 'sans réponse'}{it.mine ? (it.correct ? ' ✓' : ' ✕') : ''}</span>}
                </div>
                <p style={{ margin: '.4rem 0 0' }}><strong>Indice :</strong> <MonoQuotes text={it.clue} /></p>
                <p style={{ margin: '.25rem 0 0' }}>{it.correction}</p>
              </li>
            ))}
          </ol>
        </div>
      );
    }
    case 'card':
      return <FirstGestureCard view={view} session={session} preview={preview} headingRef={headingRef} />;
  }
}
