import type { BarsResult, QuizVerdict, RibComparison } from '../../../shared/types';
import { fmtPct } from '../lib/api';
import { AddressZoom } from './Mail';

const VERDICT_LABEL = { fiable: '✓ Fiable', non_fiable: '✕ Non fiable' } as const;

/** Affiche les passages entre « » en police à chasse fixe (distingue I, l et 1). */
export function MonoQuotes({ text }: { text: string }) {
  return <>{text.split(/(« [^»]+ »)/).map((part, i) => (part.startsWith('« ') ? <span key={i}>« <span className="mono">{part.slice(2, -2)}</span> »</span> : part))}</>;
}

export function Verdict({ v }: { v: 'fiable' | 'non_fiable' }) {
  return <span className={`verdict verdict-${v}`}>{VERDICT_LABEL[v]}</span>;
}

/** Barres horizontales : libellé complet, nombre et pourcentage. « Je préfère ne pas répondre » est affiché à part. */
export function Bars({ result, showExpected = false, className = 'bars', insufficient }: { result: BarsResult; showExpected?: boolean; className?: string; insufficient?: string }) {
  if (result.masked) return <p className="insufficient">{insufficient ?? 'Pas assez de réponses pour un résultat collectif'}</p>;
  const total = result.total;
  return (
    <div className={className} role="table" aria-label="Résultats">
      {result.rows.map((r) => (
        <div key={r.id} className={`bar-row${r.preferNot ? ' prefer-not' : ''}`} role="row">
          <span className="bar-label" role="cell">{r.label}{showExpected && r.expected ? ' — réponse attendue' : ''}</span>
          <span className="bar-track" role="cell" aria-hidden="true">
            <span className={`bar-fill${r.tone ? ` ${r.tone}` : ''}${showExpected && r.expected && !r.tone ? ' expected' : ''}`} style={{ width: `${total ? r.pct : 0}%`, display: 'block' }} />
          </span>
          <span className="bar-val" role="cell">{total ? `${r.count} · ${fmtPct(r.pct)}` : '0'}</span>
        </div>
      ))}
      <p className="total-line">{total === 0 ? 'Aucune réponse' : `${total} réponse${total > 1 ? 's' : ''}`}</p>
    </div>
  );
}

export function RibCompareView({ data }: { data: RibComparison }) {
  const rows = data.before.rows.map((b, i) => ({ b, a: data.after.rows[i] }));
  return (
    <>
      <p className="vote-q" style={{ fontSize: '3.8cqh' }}>{data.question}</p>
      <div className="rib-grid">
        {rows.map(({ a, b }) => (
          <div key={b.id} className={`rib-row${b.expected ? ' exp' : ''}`}>
            <span className="lbl">{b.label}{b.expected ? ' (réponse attendue)' : ''}</span>
            <div className="rib-bars">
              {[{ k: data.labels.before, r: b, t: data.before.total }, { k: data.labels.after, r: a, t: data.after.total }].map(({ k, r, t }) => (
                <div className="rib-bar" key={k}>
                  <span>{k}</span>
                  <span className="bar-track"><span className={`bar-fill${b.expected ? ' expected' : ''}`} style={{ width: `${t ? r.pct : 0}%`, display: 'block' }} /></span>
                  <span className="bar-val">{t ? `${r.count} · ${fmtPct(r.pct)}` : '—'}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="rib-summary">
        <span>{data.labels.before} : {data.before.total} votant{data.before.total > 1 ? 's' : ''}</span>
        <span>{data.labels.after} : {data.after.total} votant{data.after.total > 1 ? 's' : ''}</span>
        {data.deltaPoints === null
          ? <span>Comparaison indisponible</span>
          : <span className="delta">Écart sur {data.expectedId} : {data.deltaPoints > 0 ? '+' : ''}{data.deltaPoints.toLocaleString('fr-FR')} points</span>}
      </div>
      <p className="total-line">Les votants des deux tours peuvent différer : cet écart ne mesure pas le nombre de personnes ayant changé d’avis.</p>
    </>
  );
}

function PublicVote({ v }: { v: QuizVerdict }) {
  const [f, n] = v.votes.rows;
  if (!v.votes.total) return <span className="pub">Vote du public : aucune réponse</span>;
  return <span className="pub">Vote du public : {fmtPct(f.pct)} fiable · {fmtPct(n.pct)} non fiable ({v.votes.total})</span>;
}

function DetailCard({ v, pair }: { v: QuizVerdict; pair?: boolean }) {
  return (
    <section className="detail-card">
      <h2>Mail {v.id} — {v.subject}</h2>
      <div className={pair ? 'pair' : ''}><AddressZoom address={v.fromAddress} /></div>
      <div className="row"><strong>Réponse attendue :</strong> <Verdict v={v.expected} /></div>
      <div className="row mini-bars"><strong>Vote du public :</strong>
        {v.votes.total ? <span>{v.votes.rows[0].count} fiable ({fmtPct(v.votes.rows[0].pct)}) · {v.votes.rows[1].count} non fiable ({fmtPct(v.votes.rows[1].pct)})</span> : <span>Aucune réponse</span>}
      </div>
      <p className="clue">Indice décisif : <MonoQuotes text={v.clue} /></p>
      {!pair && <p className="corr">{v.correction}</p>}
    </section>
  );
}

export function QuizRevealView({ verdicts, detail }: { verdicts: QuizVerdict[]; detail: string }) {
  if (detail.startsWith('pair_')) {
    const [, a, b] = detail.split('_');
    const va = verdicts.find((v) => v.id === a), vb = verdicts.find((v) => v.id === b);
    return <div className="detail-grid pair">{va && <DetailCard v={va} pair />}{vb && <DetailCard v={vb} pair />}</div>;
  }
  if (detail !== 'overview') {
    const v = verdicts.find((x) => x.id === detail);
    if (v) return <div className="detail-grid"><DetailCard v={v} /></div>;
  }
  const cols = [verdicts.slice(0, 5), verdicts.slice(5, 10)];
  return (
    <>
      <h1>Correction — dix mails, deux intrus</h1>
      <div className="reveal-cols">
        {cols.map((col, i) => (
          <div key={i} style={{ display: 'grid', gap: '1.6cqh' }}>
            {col.map((v) => (
              <div className="rv" key={v.id}>
                <span className="num">{v.id}</span>
                <span><span className="subj">{v.shortSubject}</span><br /><PublicVote v={v} /></span>
                <Verdict v={v.expected} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
