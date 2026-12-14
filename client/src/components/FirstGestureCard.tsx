import { useEffect, useState } from 'react';
import type { PhoneView, SessionPublic } from '../../../shared/types';

type CardView = Extract<PhoneView, { kind: 'card' }>;

/**
 * Carte « Mon premier geste » : sélections LOCALES uniquement (aucune saisie, aucun envoi au serveur).
 * Elle ne contient jamais les réponses aux sondages.
 */
export function FirstGestureCard({ view, session, preview, headingRef }: { view: CardView; session: SessionPublic | null; preview?: boolean; headingRef?: React.Ref<HTMLHeadingElement> }) {
  const key = `esv.card.${session?.code ?? 'apercu'}`;
  const [sel, setSel] = useState<{ work?: string; home?: string }>(() => {
    if (preview) return {};
    try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; }
  });
  useEffect(() => { if (!preview) localStorage.setItem(key, JSON.stringify(sel)); }, [sel, key, preview]);

  const group = (name: 'work' | 'home', legend: string, choices: string[]) => (
    <fieldset>
      <legend>{legend}</legend>
      {choices.map((c) => (
        <label key={c} className="radio">
          <input type="radio" name={name} value={c} checked={sel[name] === c} disabled={preview} onChange={() => setSel((s) => ({ ...s, [name]: c }))} />
          <span>{c}</span>
        </label>
      ))}
    </fieldset>
  );

  const save = () => {
    const canvas = document.createElement('canvas');
    const W = 1080, H = 1350;
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#0d1726'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#f7f8fa'; roundRect(g, 60, 60, W - 120, H - 120, 36); g.fill();
    g.fillStyle = session?.accent || '#f5c400'; g.fillRect(60, 60, W - 120, 24);
    g.fillStyle = '#17202e';
    let y = 190;
    g.font = 'bold 64px system-ui, sans-serif'; g.fillText('Mon premier geste', 110, y); y += 70;
    g.font = '36px system-ui, sans-serif'; g.fillStyle = '#4a5568';
    g.fillText([session?.title, session?.city].filter(Boolean).join(' · '), 110, y); y += 110;
    const block = (title: string, text?: string) => {
      g.fillStyle = '#17202e'; g.font = 'bold 44px system-ui, sans-serif'; g.fillText(title, 110, y); y += 64;
      g.font = '42px system-ui, sans-serif';
      y = wrap(g, text || '— à choisir —', 110, y, W - 220, 56) + 50;
    };
    block('Au travail', sel.work);
    block('Chez moi', sel.home);
    if (view.contact) block('En cas de doute', view.contact);
    g.fillStyle = '#4a5568'; g.font = '32px system-ui, sans-serif';
    g.fillText('MLMD Events · « Et si c’était vous ? »', 110, H - 110);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'mon-premier-geste.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  };

  return (
    <div className="card-choice">
      <h1 ref={headingRef} tabIndex={-1}>{view.ended ? 'Merci !' : view.title}</h1>
      {view.ended && view.thanks && <p className="lead">{view.thanks}</p>}
      <p>Choisissez une action au travail et une action chez vous. Vos choix restent sur ce téléphone : rien n’est envoyé.</p>
      {group('work', 'Au travail', view.work)}
      {group('home', 'Chez moi', view.home)}
      {view.showContact && (
        <div className="contact" role="note">
          <strong>En cas de doute, contactez :</strong>
          {view.contact}
        </div>
      )}
      <section className="fiche" aria-label="Ma fiche">
        <h2>Ma fiche</h2>
        <dl>
          <dt>Au travail</dt><dd>{sel.work ?? '— à choisir —'}</dd>
          <dt>Chez moi</dt><dd>{sel.home ?? '— à choisir —'}</dd>
          {view.showContact && <><dt>En cas de doute</dt><dd>{view.contact}</dd></>}
        </dl>
      </section>
      {view.showContact && (
        <button type="button" className="btn btn-primary btn-block" onClick={save} disabled={preview}>Enregistrer ma fiche (image)</button>
      )}
      {view.showContact && <p style={{ marginTop: '.6rem', color: 'var(--ink-soft)' }}>Vous pouvez aussi faire une capture d’écran de la fiche ci-dessus.</p>}
    </div>
  );
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? `${line} ${word}` : word;
    if (g.measureText(test).width > max && line) { g.fillText(line, x, y); y += lh; line = word; }
    else line = test;
  }
  if (line) g.fillText(line, x, y);
  return y;
}
