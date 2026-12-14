import type { SessionPublic } from '../../../shared/types';

export function Brand({ logo }: { logo?: string | null }) {
  if (logo) return <img className="brand-logo" src={logo} alt="MLMD Events" />;
  // Logo texte de remplacement tant que le fichier n'est pas fourni.
  return (
    <span className="brand" aria-label="MLMD Events">
      <span className="brand-mlmd">MLMD</span>
      <span className="brand-events">EVENTS</span>
    </span>
  );
}

export function ModeBanner({ session }: { session?: Pick<SessionPublic, 'demo' | 'rehearsal'> | null }) {
  if (!session) return null;
  return (
    <>
      {session.demo && <div className="banner banner-demo" role="note">DÉMONSTRATION — données fictives, hors séance réelle</div>}
      {session.rehearsal && <div className="banner banner-rehearsal" role="note">RÉPÉTITION — les votes ne comptent pas</div>}
    </>
  );
}
