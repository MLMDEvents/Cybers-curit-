import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScreenView, ServerMsg, SessionPublic } from '../../../shared/types';
import { ScreenRender } from '../components/ScreenRender';
import { useLiveSocket } from '../lib/socket';

/** Projection en lecture seule : aucune commande, aucune donnée de régie. */
export function Screen({ code }: { code: string }) {
  const key = new URLSearchParams(window.location.search).get('k') ?? '';
  const [view, setView] = useState<ScreenView | null>(null);
  const [session, setSession] = useState<SessionPublic | null>(null);
  const [count, setCount] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const version = useRef(0);

  const onMessage = useCallback((m: ServerMsg) => {
    if (m.type === 'error') return setError(m.message);
    if (m.type === 'snapshot') {
      if (m.version < version.current) return;
      version.current = m.version;
      setView(m.view as ScreenView);
      setSession(m.session);
      setCount(undefined);
    } else if (m.type === 'count' && m.version >= version.current) setCount(m.count);
  }, []);
  const { state } = useLiveSocket(key ? { type: 'hello', role: 'screen', code, key } : null, onMessage);

  useEffect(() => { document.title = `Projection — ${code}`; }, [code]);

  if (!key || error) return <div className="screen-page"><p className="neutral-text" style={{ color: '#fff' }}>{error ?? 'Lien de projection incomplet. Copiez le lien depuis la régie.'}</p></div>;
  const enc = encodeURIComponent(key);
  return (
    <div className="screen-page" onDoubleClick={() => document.documentElement.requestFullscreen?.().catch(() => {})} title="Double-cliquez pour le plein écran">
      {view ? (
        <ScreenRender view={view} session={session} count={count} qrSrc={`/api/screen/${code}/qr.svg?k=${enc}`} mediaSrc={(f) => `/api/screen/${code}/media/${encodeURIComponent(f)}?k=${enc}`} />
      ) : <p style={{ color: '#fff' }}>Connexion…</p>}
      {state !== 'online' && view && <div style={{ position: 'fixed', top: 6, right: 10, color: '#888', fontSize: 14 }} aria-hidden="true">●</div>}
    </div>
  );
}
