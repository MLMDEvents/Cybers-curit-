import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BarsResult, PhoneView, ScreenView, ServerMsg, SessionPublic } from '../../../shared/types';
import { api, ApiError, formatDate } from '../lib/api';
import { useLiveSocket } from '../lib/socket';
import { Brand } from '../components/Common';
import { PhoneRender } from '../components/PhoneRender';
import { ScreenRender } from '../components/ScreenRender';
import { Bars } from '../components/Charts';

// ---------- Types des données privées de régie ----------
interface Cmd { cmd: string; label: string; primary?: boolean; confirm?: string; args?: Record<string, unknown>; danger?: boolean }
interface Step { index: number; id: string; time: string; title: string; kind: string; state: 'live' | 'past' | 'todo'; round: { status: string; total: number; attempt: number } | null; cue: string | null; note: string | null; media: string | null }
interface RegieData {
  session: { id: number; code: string; title: string; city: string; client: string; date: string; logo: string | null; accent: string; report_contact: string; status: string; rehearsal: boolean; frozen: boolean; retention_days: number | null };
  demo: boolean;
  state: { started: boolean; stepIndex: number; paused: boolean; qr: boolean; detail: string; timeline: number; startedAt: number | null; ended: boolean; revealed: Record<string, boolean> };
  version: number;
  phase: string;
  steps: Step[];
  round: { id: string; status: string; openedAt: number; closedAt: number | null; plannedSec: number; extraSec: number; total: number; attempt: number } | null;
  results: BarsResult | null;
  activeDevices: number;
  participants: number;
  now: number;
  live: { phone: PhoneView; screen: ScreenView };
  next: { index: number; title: string; phone: PhoneView; screen: ScreenView } | null;
  commands: Cmd[];
  links: { participant: string; projection: string; short: string };
  qrProblem: string | null;
  content?: unknown;
  contentErrors?: string[];
}
interface SessionItem { id: number; code: string; title: string; city: string; client: string; date: string; status: string; rehearsal: boolean; participants: number; frozen: boolean }
interface Me { user: string; demo: boolean; publicBaseUrl: string; qrProblem: string | null; retentionDays: number }

const STATUS_LABEL: Record<string, string> = { draft: 'En préparation', ready: 'Prête', open: 'Ouverte', closed: 'Fermée', archived: 'Archivée' };
const PHASE_LABEL: Record<string, string> = { accueil: 'Accueil', scene: 'Scène', vote_ouvert: 'Vote ouvert', vote_clos: 'Vote clos', revelation: 'Révélation', pause: 'Pause', fin: 'Fin' };

const toPublic = (d: RegieData): SessionPublic => ({ code: d.session.code, title: d.session.title, city: d.session.city, client: d.session.client, date: d.session.date, accent: d.session.accent, logo: d.session.logo, demo: d.demo, rehearsal: d.session.rehearsal, status: d.session.status as SessionPublic['status'] });

export function Regie() {
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);
  const refresh = useCallback(() => api<Me>('GET', '/api/regie/me').then(setMe).catch(() => setMe(null)).finally(() => setChecked(true)), []);
  useEffect(() => { refresh(); document.title = 'Régie — Et si c’était vous ?'; }, [refresh]);
  if (!checked) return <p className="loading">Chargement…</p>;
  if (!me) return <Login onDone={refresh} />;
  return <Console me={me} onLogout={() => api('POST', '/api/regie/logout').then(() => setMe(null))} />;
}

function Login({ onDone }: { onDone: () => void }) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="phone"><main className="phone-main landing">
      <Brand />
      <h1>Régie</h1>
      <p className="meta">Accès réservé au personnel de régie.</p>
      <form className="code-form" onSubmit={async (e) => {
        e.preventDefault();
        try { await api('POST', '/api/regie/login', { user, password }); onDone(); } catch (err) { setError((err as Error).message); }
      }}>
        <label className="field">Identifiant<input autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} /></label>
        <label className="field">Mot de passe<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="btn btn-primary btn-block">Se connecter</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main></div>
  );
}

// ---------- Fenêtre de confirmation ----------
interface Ask { message: string; onYes: () => void; typeCode?: string; yesLabel?: string }
function ConfirmModal({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const ok = !ask.typeCode || typed.trim().toUpperCase() === ask.typeCode;
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="modal">
        <h2 id="confirm-title">Confirmation</h2>
        <p>{ask.message}</p>
        {ask.typeCode && <label className="field">Saisissez {ask.typeCode} pour confirmer<input value={typed} onChange={(e) => setTyped(e.target.value)} /></label>}
        <div className="actions">
          <button className="btn" onClick={onClose} ref={ask.typeCode ? undefined : ref}>Annuler</button>
          <button className="btn btn-primary" disabled={!ok} onClick={() => { onClose(); ask.onYes(); }}>{ask.yesLabel ?? 'Confirmer'}</button>
        </div>
      </div>
    </div>
  );
}

// ---------- QR ----------
function QrModal({ id, links, qrProblem, demo, onClose }: { id: number; links: RegieData['links']; qrProblem: string | null; demo: boolean; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (label: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(label); } catch { setCopied('Copie impossible : sélectionnez le lien manuellement.'); } };
  const blocked = !!qrProblem && !demo;
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && (full ? setFull(false) : onClose()); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [full, onClose]);
  if (full) return <div className="qr-full" onClick={() => setFull(false)} role="dialog" aria-label="QR code plein écran"><img src={`/api/regie/sessions/${id}/qr.svg`} alt={`QR code vers ${links.participant}`} /></div>;
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="qr-title">
      <div className="modal">
        <h2 id="qr-title">QR code de la séance</h2>
        {qrProblem && <p className="warn-box">{demo ? 'Démonstration : ' : ''}{qrProblem}{demo ? ' Ce QR ne fonctionnera que sur ce réseau. Ne pas l’utiliser en salle.' : ''}</p>}
        {!blocked && <div className="qr-preview"><img src={`/api/regie/sessions/${id}/qr.svg`} alt={`QR code vers ${links.participant}`} /></div>}
        <p style={{ marginTop: '1rem' }}>Le QR encode uniquement : <strong style={{ overflowWrap: 'anywhere' }}>{links.participant}</strong></p>
        <div className="row-actions">
          {!blocked && <button className="btn" onClick={() => setFull(true)}>Plein écran</button>}
          {!blocked && <a className="btn" href={`/api/regie/sessions/${id}/qr.png?download=1`}>Télécharger PNG</a>}
          {!blocked && <a className="btn" href={`/api/regie/sessions/${id}/qr.svg?download=1`}>Télécharger SVG</a>}
          <button className="btn" onClick={() => copy('Lien public copié', links.participant)}>Copier le lien public</button>
          <button className="btn" onClick={() => copy('Lien de projection copié', links.projection)}>Copier le lien de projection</button>
          <a className="btn" href={links.projection} target="_blank" rel="noopener">Ouvrir la projection</a>
        </div>
        <p className="visually-hidden" role="status">{copied}</p>
        {copied && <p className="ok-box">{copied}</p>}
        <p style={{ color: 'var(--ink-soft)' }}>Le lien de projection est distinct : il n’affiche que la vue salle, sans aucune commande. Ne le diffusez pas au public.</p>
        <div className="actions"><button className="btn btn-primary" onClick={onClose}>Fermer</button></div>
      </div>
    </div>
  );
}

// ---------- Console ----------
function Console({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [list, setList] = useState<SessionItem[]>([]);
  const [selected, setSelected] = useState<number | null>(() => Number(new URLSearchParams(location.search).get('s')) || null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<SessionItem[]>('GET', '/api/regie/sessions').then(setList).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (selected) history.replaceState(null, '', `/regie?s=${selected}`); }, [selected]);

  const current = list.find((s) => s.id === selected);
  if (current?.status === 'open') {
    return <LiveConsole id={current.id} onBack={() => { setSelected(null); history.replaceState(null, '', '/regie'); load(); }} onChanged={load} />;
  }
  return (
    <div className="regie">
      {me.demo && <div className="banner banner-demo">DÉMONSTRATION — base de données séparée, identifiants de démonstration</div>}
      <header className="regie-top">
        <Brand /><span className="title">Régie</span><span className="spacer" />
        <span>{me.user}</span><button className="btn btn-small" onClick={onLogout}>Se déconnecter</button>
      </header>
      {me.qrProblem && <p className="warn-box" style={{ margin: '1rem' }}>Adresse publique : {me.qrProblem}</p>}
      <div className="regie-layout">
        <nav aria-label="Séances">
          <CreateSession onCreated={(id) => { load(); setSelected(id); }} />
          <h2 style={{ marginTop: '1rem' }}>Séances</h2>
          <ul className="sessions-list">
            {list.map((s) => (
              <li key={s.id}>
                <button aria-current={s.id === selected} onClick={() => setSelected(s.id)}>
                  <strong>{s.title}</strong><span className="st">{STATUS_LABEL[s.status]}</span><br />
                  <span style={{ color: 'var(--ink-soft)' }}>{[s.city, s.date && formatDate(s.date), s.code].filter(Boolean).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
          {error && <p className="error">{error}</p>}
        </nav>
        <main>{selected ? <PrepPanel key={selected} id={selected} onChanged={load} onSelect={setSelected} /> : <p>Choisissez ou créez une séance.</p>}</main>
      </div>
    </div>
  );
}

function CreateSession({ onCreated }: { onCreated: (id: number) => void }) {
  const [title, setTitle] = useState('Et si c’était vous ?');
  const [city, setCity] = useState('');
  const [date, setDate] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault();
      try { const r = await api<{ id: number }>('POST', '/api/regie/sessions', { title, city, date }); onCreated(r.id); } catch (x) { setErr((x as Error).message); }
    }}>
      <h2>Nouvelle séance</h2>
      <label className="field">Titre<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field">Ville<input value={city} onChange={(e) => setCity(e.target.value)} /></label>
      <label className="field">Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <button className="btn btn-primary btn-block" style={{ marginTop: '.75rem' }}>Créer</button>
      {err && <p className="error">{err}</p>}
    </form>
  );
}

function PrepPanel({ id, onChanged, onSelect }: { id: number; onChanged: () => void; onSelect: (id: number) => void }) {
  const [d, setD] = useState<RegieData | null>(null);
  const [meta, setMeta] = useState<Record<string, string>>({});
  const [json, setJson] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [qr, setQr] = useState(false);
  const load = useCallback(async () => {
    const data = await api<RegieData>('GET', `/api/regie/sessions/${id}`);
    setD(data);
    const s = data.session;
    setMeta({ title: s.title, city: s.city, client: s.client, date: s.date, accent: s.accent, report_contact: s.report_contact, retention_days: s.retention_days?.toString() ?? '' });
    setJson(JSON.stringify(data.content, null, 2));
    setErrors(data.contentErrors ?? []);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <p>Chargement…</p>;
  const s = d.session;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg(ok); await load(); onChanged(); } catch (e) {
      const err = e as ApiError;
      setErrors(err.data?.errors ?? []);
      setMsg(err.message);
    }
  };
  const field = (k: string, label: string, type = 'text') => (
    <label className="field" key={k}>{label}<input type={type} value={meta[k] ?? ''} onChange={(e) => setMeta({ ...meta, [k]: e.target.value })} /></label>
  );
  return (
    <div>
      <h1>{s.title} <span className="st">{STATUS_LABEL[s.status]}</span>{s.rehearsal && <span className="st">Répétition</span>}</h1>
      <p>Code public : <strong style={{ fontSize: '1.3rem', letterSpacing: '.1em' }}>{s.code}</strong> · {d.links.participant}</p>
      <div className="row-actions">
        {s.status === 'draft' && <button className="btn" onClick={() => run(() => api('POST', `/api/regie/sessions/${id}/prepare`), 'Lot validé : séance prête.')}>Préparer (valider le lot)</button>}
        {['draft', 'ready'].includes(s.status) && <button className="btn btn-primary" onClick={() => setAsk({ message: 'Ouvrir la salle ? Les contenus seront figés pour cette date et le public pourra rejoindre la séance.', yesLabel: 'Ouvrir la salle', onYes: () => run(() => api('POST', `/api/regie/sessions/${id}/open`), 'Salle ouverte.') })}>Ouvrir la salle</button>}
        {['draft', 'ready'].includes(s.status) && !s.rehearsal && <button className="btn" onClick={() => run(async () => { const r = await api<{ id: number }>('POST', `/api/regie/sessions/${id}/rehearsal`); onSelect(r.id); }, 'Répétition créée.')}>Tester (répétition isolée)</button>}
        <button className="btn" onClick={() => setQr(true)}>Afficher le QR</button>
        <button className="btn" onClick={() => run(async () => { const r = await api<{ id: number }>('POST', `/api/regie/sessions/${id}/duplicate`); onSelect(r.id); }, 'Séance dupliquée (nouveau code, aucun vote).')}>Dupliquer pour une nouvelle date</button>
        {['closed', 'archived'].includes(s.status) && <a className="btn" href={`/api/regie/sessions/${id}/export.csv`}>Exporter les résultats (CSV)</a>}
        {s.status === 'closed' && <button className="btn" onClick={() => run(() => api('POST', `/api/regie/sessions/${id}/archive`), 'Séance archivée.')}>Archiver</button>}
        <button className="btn btn-danger" onClick={() => setAsk({ message: 'Supprimer définitivement cette séance et tous ses résultats ?', typeCode: s.code, yesLabel: 'Supprimer', onYes: () => run(async () => { await api('DELETE', `/api/regie/sessions/${id}`, { confirmCode: s.code }); onSelect(0); }, 'Séance supprimée.') })}>Supprimer</button>
      </div>
      {msg && <p className={errors.length ? 'error' : 'ok-box'} role="status">{msg}</p>}

      <section className="panel">
        <h2>Informations de la séance</h2>
        <div className="form-grid">
          {field('title', 'Titre')}{field('city', 'Ville')}{field('client', 'Client')}{field('date', 'Date', 'date')}
          {field('accent', 'Couleur d’accent (#RRGGBB)')}{field('report_contact', 'Contact de signalement (affiché à la fin)')}
          {field('retention_days', 'Conservation des résultats (jours, vide = défaut)', 'number')}
          <label className="field">Logo (PNG, JPEG, SVG — 300 Ko max)
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const r = new FileReader();
              r.onload = () => run(() => api('PATCH', `/api/regie/sessions/${id}`, { logo: r.result }), 'Logo enregistré.');
              r.readAsDataURL(f);
            }} />
          </label>
        </div>
        <div className="row-actions">
          <button className="btn btn-primary" onClick={() => run(() => api('PATCH', `/api/regie/sessions/${id}`, { ...meta, retention_days: meta.retention_days || null }), 'Informations enregistrées.')}>Enregistrer</button>
          {s.logo && <button className="btn" onClick={() => run(() => api('PATCH', `/api/regie/sessions/${id}`, { logo: null }), 'Logo retiré : logo texte MLMD Events.')}>Retirer le logo</button>}
        </div>
      </section>

      <section className="panel">
        <h2>Contenus (textes, minutages, dix mails, choix, explications)</h2>
        {s.frozen ? <p className="warn-box">Contenus figés depuis l’ouverture. Dupliquez la séance pour préparer une autre date.</p>
          : <p>Le lot est validé à chaque enregistrement : exactement dix mails distincts, huit fiables et deux non fiables, deux tours RIB identiques, trois sondages avec « Je préfère ne pas répondre ».</p>}
        {errors.length > 0 && <ul className="error">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {!errors.length && <p className="ok-box">Lot de contenus valide.</p>}
        <label className="visually-hidden" htmlFor="json">Contenus au format JSON</label>
        <textarea id="json" className="json-editor" value={json} readOnly={s.frozen} spellCheck={false} onChange={(e) => setJson(e.target.value)} />
        {!s.frozen && (
          <div className="row-actions">
            <button className="btn btn-primary" onClick={() => {
              let parsed: unknown;
              try { parsed = JSON.parse(json); } catch (e) { setErrors([`JSON illisible : ${(e as Error).message}`]); return; }
              run(() => api('PUT', `/api/regie/sessions/${id}/content`, parsed), 'Contenus validés et enregistrés.');
            }}>Valider et enregistrer les contenus</button>
            <button className="btn" onClick={() => setAsk({ message: 'Remplacer les contenus par la version de démonstration ?', onYes: () => run(() => api('POST', `/api/regie/sessions/${id}/content/reset`), 'Contenus de démonstration rétablis.') })}>Rétablir les contenus par défaut</button>
          </div>
        )}
      </section>
      {qr && <QrModal id={id} links={d.links} qrProblem={d.qrProblem} demo={d.demo} onClose={() => setQr(false)} />}
      {ask && <ConfirmModal ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}

function useNow(ms = 250) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
const mmss = (ms: number) => {
  const neg = ms < 0; const s = Math.floor(Math.abs(ms) / 1000);
  return `${neg ? '−' : ''}${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function LiveConsole({ id, onBack, onChanged }: { id: number; onBack: () => void; onChanged: () => void }) {
  const [d, setD] = useState<RegieData | null>(null);
  const [offset, setOffset] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [qr, setQr] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow();
  const onMessage = useCallback((m: ServerMsg) => {
    if (m.type === 'regie') { const data = m.data as RegieData; setD(data); setOffset(data.now - Date.now()); }
    if (m.type === 'error') setErr(m.message);
  }, []);
  const { state } = useLiveSocket({ type: 'hello', role: 'regie', sessionId: id }, onMessage);

  const send = useCallback(async (c: Cmd, confirmed = false) => {
    setErr(null);
    setBusy(true);
    try {
      await api('POST', `/api/regie/sessions/${id}/command`, { cmd: c.cmd, args: c.args ?? {}, confirmed });
    } catch (e) {
      const x = e as ApiError;
      if (x.data?.needConfirm) setAsk({ message: x.message, onYes: () => send(c, true) });
      else setErr(x.message);
    } finally { setBusy(false); }
  }, [id]);

  // Raccourci clavier : Espace / Entrée sur la barre déclenche l'action principale via le focus ; « Q » affiche le QR.
  const primary = d?.commands.find((c) => c.primary);
  const curStep = d && d.state.stepIndex >= 0 ? d.steps[d.state.stepIndex] : null;
  const pub = useMemo(() => (d ? toPublic(d) : null), [d]);
  if (!d || !pub) return <p className="loading">Connexion à la régie…</p>;

  const round = d.round;
  const serverNow = now + offset;
  const remaining = round && round.status === 'open' ? round.openedAt + (round.plannedSec + round.extraSec) * 1000 - serverNow : null;
  const elapsed = d.state.startedAt ? serverNow - d.state.startedAt : 0;
  const selStep = sel !== null ? d.steps[sel] : null;
  const isQuizReveal = curStep?.kind === 'quiz_reveal' && d.state.revealed?.[curStep.id];

  return (
    <div className="regie">
      {d.demo && <div className="banner banner-demo">DÉMONSTRATION</div>}
      {d.session.rehearsal && <div className="banner banner-rehearsal">RÉPÉTITION — séance isolée</div>}
      <header className="regie-top">
        <button className="btn btn-small" onClick={onBack}>← Séances</button>
        <Brand logo={d.session.logo} />
        <span className="title">{d.session.title} · {d.session.city} · code {d.session.code}</span>
        <span className={`phase phase-${d.phase}`} role="status">{PHASE_LABEL[d.phase] ?? d.phase}</span>
        <span className="spacer" />
        <span className={state === 'online' ? '' : 'conn-offline'}>{state === 'online' ? 'Régie connectée' : 'Reconnexion…'}</span>
        <button className="btn btn-small" onClick={() => setQr(true)}>QR et liens</button>
        <button className="btn btn-small btn-danger" onClick={() => setAsk({ message: 'Fermer la séance ? Les téléphones afficheront « Séance terminée ». Seuls les résultats agrégés sont conservés.', yesLabel: 'Fermer la séance', onYes: async () => { try { await api('POST', `/api/regie/sessions/${id}/close`, { confirmed: true }); onChanged(); onBack(); } catch (e) { setErr((e as Error).message); } } })}>Fermer la séance</button>
      </header>
      <div className="regie-grid">
        {/* Conduite */}
        <section className="col" aria-label="Conduite">
          <h2>Conduite</h2>
          <ol className="conduct">
            {d.steps.map((s) => (
              <li key={s.id} className={`${s.state}${sel === s.index ? ' sel' : ''}`}>
                <button onClick={() => setSel(sel === s.index ? null : s.index)} aria-current={s.state === 'live' ? 'step' : undefined}>
                  <span className="t">{s.time}</span>
                  <span>{s.title}</span>
                  <span className="badge">{s.state === 'live' ? 'EN DIRECT' : s.round ? `${s.round.status === 'open' ? 'ouvert' : s.round.status === 'aggregated' ? 'agrégé' : s.round.status === 'revealed' ? 'révélé' : 'clos'} · ${s.round.total}` : s.state === 'past' ? 'fait' : ''}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>

        {/* Aperçus */}
        <section className="col" aria-label="Aperçus">
          <div className="pv pv-live">
            <h2>● En direct {curStep ? `— ${curStep.time} ${curStep.title}` : '— accueil'}</h2>
            <div className="pv-row">
              <div className="pv-phone" aria-label="Aperçu téléphone"><div className="inner" inert><div className="phone"><main className="phone-main"><PhoneRender view={d.live.phone} session={pub} preview /></main></div></div></div>
              <div className="pv-screen" aria-label="Aperçu projection"><ScreenRender view={d.live.screen} session={pub} qrSrc={`/api/regie/sessions/${id}/qr.svg`} /></div>
            </div>
          </div>
          {d.next && (
            <div className="pv" style={{ marginTop: '1rem' }}>
              <h2>À suivre — {d.steps[d.next.index].time} {d.next.title}</h2>
              <div className="pv-row">
                <div className="pv-phone"><div className="inner" inert><div className="phone"><main className="phone-main"><PhoneRender view={d.next.phone} session={pub} preview /></main></div></div></div>
                <div className="pv-screen"><ScreenRender view={d.next.screen} session={pub} qrSrc={`/api/regie/sessions/${id}/qr.svg`} /></div>
              </div>
            </div>
          )}
        </section>

        {/* Indicateurs */}
        <aside className="col" aria-label="Indicateurs">
          <div className="side-stats">
            <div className="stat"><div className="v">{d.activeDevices}</div><div className="k">appareils actifs</div></div>
            <div className="stat"><div className="v">{round ? round.total : '—'}</div><div className="k">réponses enregistrées (tour en cours)</div></div>
            <div className="stat"><div className="v">{d.state.startedAt ? mmss(elapsed) : '—'}</div><div className="k">temps écoulé</div></div>
            <div className="stat"><div className="v">{d.participants}</div><div className="k">navigateurs entrés</div></div>
          </div>
          {remaining !== null && (
            <div className="panel" style={{ marginTop: '.75rem' }}>
              <div className="k">Repère de vote (aucune clôture automatique)</div>
              <div className={`timer${remaining <= 0 ? ' over' : remaining <= 10000 ? ' alert' : ''}`} role="timer" aria-live="off">{mmss(remaining)}</div>
              {remaining <= 10000 && remaining > 0 && <div role="alert">Fin dans 10 secondes</div>}
            </div>
          )}
          {curStep?.cue && <p className="cue"><strong>Repère de lancement :</strong> {curStep.cue}</p>}
          {curStep?.media && <p className="cue">Média de projection : {curStep.media} (si absent, écran neutre)</p>}
          {curStep?.note && <p className="note"><strong>Note animateur :</strong> {curStep.note}</p>}
          {d.results && (
            <div className="panel results-mini">
              <h3>Résultats (régie uniquement)</h3>
              <Bars result={d.results} className="bars" insufficient="Moins de 5 réponses : résultat masqué" />
            </div>
          )}
          {isQuizReveal && (
            <div className="panel">
              <h3>Correction affichée en grand</h3>
              <div className="row-actions">
                {['overview', 'pair_03_04', 'pair_08_09'].map((k) => (
                  <button key={k} className="btn btn-small" aria-pressed={d.state.detail === k} onClick={() => send({ cmd: 'detail', label: '', args: { detail: k } })}>
                    {k === 'overview' ? 'Vue d’ensemble' : k === 'pair_03_04' ? 'Paire 03 / 04' : 'Paire 08 / 09'}
                  </button>
                ))}
                {Array.from({ length: 10 }, (_, i) => String(i + 1).padStart(2, '0')).map((k) => (
                  <button key={k} className="btn btn-small" aria-pressed={d.state.detail === k} onClick={() => send({ cmd: 'detail', label: '', args: { detail: k } })}>{k}</button>
                ))}
              </div>
            </div>
          )}
          {selStep && selStep.state !== 'live' && (
            <div className="panel">
              <p>Étape sélectionnée : <strong>{selStep.time} {selStep.title}</strong></p>
              {selStep.cue && <p className="cue">{selStep.cue}</p>}
              {selStep.note && <p className="note">{selStep.note}</p>}
            </div>
          )}
          {err && <p className="error" role="alert">{err}</p>}
        </aside>
      </div>

      {/* Barre de commandes fixe : une seule action principale */}
      <nav className="cmdbar" aria-label="Commandes">
        {primary && <button className="btn btn-primary" disabled={busy} onClick={() => send(primary)}>{primary.label}</button>}
        {sel !== null && sel !== d.state.stepIndex && d.state.started && (
          <button className="btn" disabled={busy} onClick={() => { send({ cmd: 'goto', label: '', args: { index: sel } }); setSel(null); }}>Diffuser : {d.steps[sel].title}</button>
        )}
        {d.commands.filter((c) => !c.primary).map((c) => (
          <button key={c.cmd + c.label} className={`btn${c.danger ? ' btn-danger' : ''}`} disabled={busy}
            onClick={() => (c.confirm ? setAsk({ message: confirmText(c), onYes: () => send(c, true) }) : send(c))}>{c.label}</button>
        ))}
      </nav>
      {qr && <QrModal id={id} links={d.links} qrProblem={d.qrProblem} demo={d.demo} onClose={() => setQr(false)} />}
      {ask && <ConfirmModal ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}

function confirmText(c: Cmd) {
  switch (c.confirm) {
    case 'skip': return 'Sauter ce vote sans l’ouvrir ?';
    case 'reopen': return 'Rouvrir ce vote avant la révélation ? Les réponses déjà reçues sont conservées.';
    case 'relaunch': return 'Relancer crée un nouveau tour vide ; le tour précédent reste archivé. Continuer ?';
    case 'finish': return 'Terminer la conférence ? Tous les votes seront fermés et les téléphones afficheront le remerciement.';
    default: return `${c.label} ?`;
  }
}
