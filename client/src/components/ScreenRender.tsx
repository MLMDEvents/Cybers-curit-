import { useState } from 'react';
import type { ScreenView, SessionPublic } from '../../../shared/types';
import { Bars, QuizRevealView, RibCompareView } from './Charts';
import { Known, MailView } from './Mail';
import { Brand } from './Common';
import { formatDate } from '../lib/api';

interface Props {
  view: ScreenView;
  session: SessionPublic | null;
  count?: number;
  qrSrc?: string | null; // URL de l'image QR (générée par notre serveur)
  mediaSrc?: (file: string) => string;
}

/** Rendu de la projection, en 16:9. Utilisé en salle et dans les aperçus de régie. */
export function ScreenRender({ view, session, count, qrSrc, mediaSrc }: Props) {
  const black = view.kind === 'neutral' && view.black && !view.text;
  return (
    <div className={`stage${black ? ' black' : ''}`} style={session ? ({ ['--accent' as string]: session.accent }) : undefined}>
      <div className="stage-inner">
        <ScreenBody view={view} session={session} count={count} qrSrc={qrSrc} mediaSrc={mediaSrc} />
      </div>
      {!black && view.kind !== 'neutral' && (
        <div className="stage-foot">
          <Brand logo={session?.logo} />
          <span>{session?.demo ? 'DÉMONSTRATION · ' : ''}{session?.rehearsal ? 'RÉPÉTITION · ' : ''}Simulation pédagogique · exemples fictifs</span>
        </div>
      )}
    </div>
  );
}

function Media({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null; // fichier absent : on garde l'écran neutre, le direct n'est pas bloqué
  if (/\.(png|jpe?g)$/i.test(src.split('?')[0])) return <img className="media-img" src={src} alt="" onError={() => setFailed(true)} />;
  return <video src={src} autoPlay playsInline controls={false} onError={() => setFailed(true)} />;
}

function ScreenBody({ view, session, count, qrSrc, mediaSrc }: Props) {
  switch (view.kind) {
    case 'not_open':
      return <p className="neutral-text">La salle n’est pas encore ouverte.</p>;
    case 'closed':
      return <p className="neutral-text">Séance terminée. Merci !</p>;
    case 'welcome':
      return (
        <div className="welcome-grid">
          <div className="qr-box">{qrSrc ? <img src={qrSrc} alt={`QR code vers ${view.url}`} /> : null}</div>
          <div className="welcome-text">
            {!view.qrOnly && <h1>{session?.title}</h1>}
            {!view.qrOnly && <p className="where">{[session?.city, session?.date ? formatDate(session.date) : ''].filter(Boolean).join(' · ')}</p>}
            <p className="fallback">Scannez le QR code avec l’appareil photo.<br />Sinon, allez sur</p>
            <p className="url">{view.urlShort}</p>
            <p className="fallback">et saisissez le code</p>
            <span className="code">{view.code}</span>
          </div>
        </div>
      );
    case 'neutral':
      return (
        <>
          {view.media && mediaSrc ? <Media src={mediaSrc(view.media)} /> : null}
          {view.text ? <p className="neutral-text">{view.text}</p> : null}
        </>
      );
    case 'message':
      return (
        <div className="screen-message">
          <h1>{view.title}</h1>
          {view.list
            ? <ul className="gestures">{view.lines.map((l) => <li key={l}>{l}</li>)}</ul>
            : view.lines.map((l, i) => <p key={i}>{l}</p>)}
        </div>
      );
    case 'vote': {
      const n = count ?? view.count;
      const countBox = (
        <div className="count-box" aria-live="polite">
          <span className="n">{n}</span>
          {view.status === 'open' ? `réponse${n > 1 ? 's' : ''} reçue${n > 1 ? 's' : ''}` : view.status === 'closed' ? 'Vote clos' : 'Le vote va s’ouvrir'}
        </div>
      );
      if (view.mail) {
        return (
          <div className="screen-mail">
            <div className="side">
              <h1>Mail {view.mail.id} sur {String(view.mail.total).padStart(2, '0')}</h1>
              <p className="mailbox-label">{view.mail.mailboxLabel}</p>
              <Known text={view.mail.known} />
              {countBox}
            </div>
            <MailView mail={view.mail} big zoomable={false} />
          </div>
        );
      }
      return (
        <>
          <h1>{view.title}</h1>
          <p className="vote-q">{view.question}</p>
          <div style={{ maxWidth: '40cqw' }}>{countBox}</div>
        </>
      );
    }
    case 'bars':
      return (
        <>
          <h1>{view.title}</h1>
          <p className="vote-q" style={{ fontSize: '4cqh' }}>{view.question}</p>
          <Bars result={view.result} insufficient={view.note} />
        </>
      );
    case 'quiz_reveal':
      return <QuizRevealView verdicts={view.verdicts} detail={view.detail} />;
    case 'rib_compare':
      return <><h1>{view.title}</h1><RibCompareView data={view.data} /></>;
    case 'timeline':
      return (
        <>
          <h1>{view.title}</h1>
          <ol className="timeline">
            {view.items.map((it, i) => (
              <li key={it.label} className={i < view.shown ? '' : 'hidden'} aria-hidden={i >= view.shown}>
                <span className="lab">{it.label}</span><span>{it.text}</span>
              </li>
            ))}
          </ol>
        </>
      );
    case 'end':
      return <div className="screen-message"><h1>{view.title}</h1>{view.lines.map((l) => <p key={l}>{l}</p>)}</div>;
  }
}
