import { useId, useState } from 'react';
import type { PublicMail } from '../../../shared/types';
import { spellChar } from '../../../shared/score';

// Couleurs d'avatar neutres (jamais vert ni rouge, réservés au jugement).
const AVATAR = ['#5b6ee1', '#8e5bd1', '#b0662a', '#3d6b8f', '#6d6d8a', '#a14a86'];
function avatarColor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR[h % AVATAR.length];
}

export function Known({ text }: { text: string }) {
  return (
    <aside className="known" aria-label="Ce que vous savez déjà">
      <h2>Ce que vous savez déjà</h2>
      <p>{text}</p>
    </aside>
  );
}

/** Adresse agrandie + épellation : présentée de la même façon pour toutes les adresses. */
export function AddressZoom({ address }: { address: string }) {
  return (
    <div className="addr-zoom">
      <p className="addr-big" aria-hidden="true">{address}</p>
      <ol className="spell" aria-label={`Adresse épelée : ${address}`}>
        {[...address].map((ch, i) => (
          <li key={i} aria-label={spellChar(ch)}>
            <span className="g" aria-hidden="true">{ch}</span>
            <span className="d" aria-hidden="true">{spellChar(ch).replace(/^. /, '').replace(/^chiffre .$/, 'chiffre')}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Vue de lecture d'un mail reprenant les codes visuels d'une messagerie mobile. Texte inerte : aucun lien. */
export function MailView({ mail, zoomable = true, big = false }: { mail: PublicMail; zoomable?: boolean; big?: boolean }) {
  const [zoom, setZoom] = useState(false);
  const id = useId();
  const initial = mail.fromName.trim().charAt(0).toUpperCase();
  return (
    <article className="gm" aria-label={`Mail : ${mail.subject}`}>
      <div className="gm-sim"><span>Simulation pédagogique</span><span>{mail.mailboxLabel}</span></div>
      <div className="gm-body-wrap">
        <h2 className="gm-subject">{mail.subject}</h2>
        <span className="gm-chip">Boîte de réception</span>
        <div className="gm-from">
          <div className="gm-avatar" style={{ background: avatarColor(mail.fromName) }} aria-hidden="true">{initial}</div>
          <div className="gm-name-line">
            <span className="gm-name">{mail.fromName}</span>
            <span className="gm-date">{mail.dateLabel}</span>
          </div>
          <div>
            <div className="gm-addr">{mail.fromAddress}</div>
            <div className="gm-tome">À moi</div>
          </div>
        </div>
        <p className="gm-text">{mail.body}</p>
        {zoomable && !big && (
          <>
            <button type="button" className="btn btn-small gm-zoom-btn" aria-expanded={zoom} aria-controls={id} onClick={() => setZoom((z) => !z)}>
              {zoom ? 'Masquer l’adresse agrandie' : 'Agrandir et épeler l’adresse'}
            </button>
            <div id={id} hidden={!zoom}>{zoom && <AddressZoom address={mail.fromAddress} />}</div>
          </>
        )}
      </div>
    </article>
  );
}
