import { useEffect, useRef, useState } from 'react';
import type { ClientMsg, ServerMsg } from '../../../shared/types';

export type ConnState = 'connecting' | 'online' | 'offline';

/**
 * Connexion temps réel avec reconnexion automatique (téléphone verrouillé, coupure réseau…).
 * À chaque (re)connexion, le message « hello » est renvoyé et le serveur répond par un instantané complet.
 */
export function useLiveSocket(hello: ClientMsg | null, onMessage: (m: ServerMsg) => void) {
  const [state, setState] = useState<ConnState>('connecting');
  const wsRef = useRef<WebSocket | null>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  const helloKey = hello ? JSON.stringify(hello) : null;

  useEffect(() => {
    if (!helloKey) return;
    let stopped = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let lastSeen = Date.now();

    const connect = () => {
      if (stopped) return;
      clearTimeout(timer);
      setState((s) => (s === 'online' ? 'offline' : s));
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => { retry = 0; lastSeen = Date.now(); ws.send(helloKey); };
      ws.onmessage = (ev) => {
        lastSeen = Date.now();
        let m: ServerMsg;
        try { m = JSON.parse(ev.data); } catch { return; }
        if ((m as { type: string }).type === 'pong') return;
        if (m.type === 'snapshot' || m.type === 'regie') setState('online');
        handler.current(m);
      };
      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        setState('offline');
        if (stopped) return;
        retry++;
        timer = setTimeout(connect, Math.min(5000, 400 * retry) + Math.random() * 400);
      };
      ws.onerror = () => ws.close();
    };

    // Retour au premier plan (téléphone déverrouillé) : vérifier immédiatement la connexion.
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      const ws = wsRef.current;
      if (!ws || ws.readyState > 1 || Date.now() - lastSeen > 25000) { ws?.close(); connect(); }
      else ws.send(JSON.stringify({ type: 'ping' }));
    };
    heartbeat = setInterval(() => {
      const ws = wsRef.current;
      if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'ping' }));
      if (ws && Date.now() - lastSeen > 45000) ws.close();
    }, 15000);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    };
  }, [helloKey]);

  const send = (m: ClientMsg): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; }
    return false;
  };
  return { state, send };
}
