import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClientMsg, MySelection, PhoneView, ServerMsg, SessionPublic } from '../../../shared/types';
import { Brand, ModeBanner } from '../components/Common';
import { PhoneRender, type Feedback } from '../components/PhoneRender';
import { api, formatDate } from '../lib/api';
import { useLiveSocket } from '../lib/socket';

const LATE = 'Vote clos, réponse non enregistrée';
const tokenKey = (code: string) => `esv.token.${code}`;

function viewKey(v: PhoneView | null) {
  if (!v) return '';
  if (v.kind === 'vote') return `vote:${v.roundId}`;
  return `${v.kind}:${'title' in v ? v.title : ''}`;
}

export function Participant({ code }: { code: string }) {
  const [info, setInfo] = useState<SessionPublic | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(tokenKey(code)));
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [view, setView] = useState<PhoneView | null>(null);
  const [session, setSession] = useState<SessionPublic | null>(null);
  const [mine, setMine] = useState<MySelection | null>(null);
  const [pending, setPending] = useState<(MySelection & { reqId: string }) | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const version = useRef(0);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastKey = useRef('');

  useEffect(() => {
    api<SessionPublic>('GET', `/api/public/sessions/${code}`).then(setInfo).catch((e) => setInfoError(e.message));
  }, [code]);

  const hello: ClientMsg | null = token ? { type: 'hello', role: 'participant', code, token } : null;

  const sendRef = useRef<(m: ClientMsg) => boolean>(() => false);
  const onMessage = useCallback((m: ServerMsg) => {
    if (m.type === 'error') {
      if (m.code === 'unknown_token' || m.code === 'unknown_session') {
        localStorage.removeItem(tokenKey(code));
        setToken(null);
        setJoinError(m.code === 'unknown_session' ? 'Cette séance n’existe plus.' : null);
      }
      return;
    }
    if (m.type === 'snapshot') {
      if (m.version < version.current) return; // instantané périmé
      version.current = m.version;
      const v = m.view as PhoneView;
      setSession(m.session);
      setView(v);
      setMine(m.mine ?? null);
      // Vote en attente (envoyé hors connexion) : le renvoyer seulement si le MÊME tour est toujours ouvert.
      const p = pendingRef.current;
      if (p) {
        if (v.kind === 'vote' && v.status === 'open' && v.roundId === p.roundId) {
          sendRef.current({ type: 'vote', reqId: p.reqId, roundId: p.roundId, choice: p.choice });
        } else {
          setPending(null);
          setFeedback({ roundId: p.roundId, kind: 'late', text: LATE });
        }
      }
      return;
    }
    if (m.type === 'vote_ack') {
      const p = pendingRef.current;
      if (m.ok) {
        setMine({ roundId: m.roundId, choice: m.choice });
        if (p && p.reqId === m.reqId) setPending(null);
        setFeedback({ roundId: m.roundId, kind: 'ok', text: 'Réponse enregistrée' });
      } else {
        if (p && p.reqId === m.reqId) setPending(null);
        if (m.reason === 'closed' || m.reason === 'stale') setFeedback({ roundId: m.roundId, kind: 'late', text: LATE });
        else setFeedback({ roundId: m.roundId, kind: 'error', text: 'Réponse refusée. Réessayez.' });
      }
    }
  }, [code]);

  const { state, send } = useLiveSocket(hello, onMessage);
  sendRef.current = send;

  // Nouvelle question : remonter en haut et annoncer le titre au lecteur d'écran.
  useLayoutEffect(() => {
    const k = viewKey(view);
    if (k && k !== lastKey.current) {
      const first = lastKey.current === '';
      lastKey.current = k;
      window.scrollTo({ top: 0 });
      if (!first) headingRef.current?.focus({ preventScroll: true });
    }
  }, [view]);

  useEffect(() => {
    const accent = (session ?? info)?.accent;
    if (accent) document.documentElement.style.setProperty('--accent', accent);
  }, [session, info]);

  const vote = (roundId: string, choice: string) => {
    if (view?.kind !== 'vote' || view.status !== 'open' || view.roundId !== roundId) return;
    const reqId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    setPending({ roundId, choice, reqId });
    setFeedback(null);
    send({ type: 'vote', reqId, roundId, choice }); // si hors ligne : renvoyé à la reconnexion, si le tour est encore ouvert
  };

  const join = async () => {
    setJoining(true);
    setJoinError(null);
    try {
      const r = await api<{ token: string }>('POST', `/api/public/sessions/${code}/join`);
      localStorage.setItem(tokenKey(code), r.token);
      setToken(r.token);
    } catch (e) {
      setJoinError((e as Error).message);
    } finally {
      setJoining(false);
    }
  };

  const s = session ?? info;
  const shortTitle = s?.title ?? 'Et si c’était vous ?';

  if (infoError && !token) {
    return (
      <div className="phone"><main className="phone-main landing">
        <Brand />
        <h1>Séance introuvable</h1>
        <p className="error" role="alert">{infoError}</p>
        <p><a href="/">Saisir un autre code</a></p>
      </main></div>
    );
  }

  // Page d'accueil avant connexion
  if (!token) {
    return (
      <div className="phone">
        <ModeBanner session={info} />
        <main className="phone-main landing">
          {info?.logo ? <Brand logo={info.logo} /> : <Brand />}
          <h1>{info?.title ?? 'Et si c’était vous ?'}</h1>
          <p className="meta">{[info?.city, info?.date ? formatDate(info.date) : ''].filter(Boolean).join(' · ')}</p>
          <button className="btn btn-primary btn-block" style={{ minHeight: 60, fontSize: '1.2rem' }} onClick={join} disabled={joining || !info}>
            {joining ? 'Connexion…' : 'Rejoindre la conférence'}
          </button>
          <p className="note">Aucun nom demandé. Gardez cette page ouverte, les questions apparaîtront ici.</p>
          {joinError && <p className="error" role="alert">{joinError}</p>}
        </main>
      </div>
    );
  }

  const conn = state === 'online'
    ? <span className="conn conn-online" role="status">Vous êtes dans la salle</span>
    : <span className="conn conn-offline" role="status">{state === 'connecting' ? 'Connexion…' : 'Reconnexion en cours…'}</span>;

  return (
    <div className="phone">
      <ModeBanner session={s} />
      <header className="phone-top">
        <span className="short-title">{shortTitle}</span>
        {conn}
      </header>
      <main className="phone-main" id="contenu">
        {view ? (
          <PhoneRender view={view} session={s} mine={mine} pending={pending} feedback={feedback} onVote={vote} headingRef={headingRef} />
        ) : (
          <div className="waiting"><h1 className="eyes">Connexion à la salle…</h1></div>
        )}
      </main>
    </div>
  );
}
