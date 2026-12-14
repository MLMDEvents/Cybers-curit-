import { useState } from 'react';
import { Brand } from '../components/Common';
import { api } from '../lib/api';

/** Page racine : adresse courte de secours. On y saisit le code de séance si le QR n'est pas lisible. */
export function Home() {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (c.length < 6) return setError('Le code compte au moins six caractères.');
    try {
      await api('GET', `/api/public/sessions/${c}`);
      window.location.href = `/s/${c}`;
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="phone">
      <main className="phone-main landing">
        <Brand />
        <h1>Et si c’était vous ?</h1>
        <p className="meta">Saisissez le code de séance affiché à l’écran.</p>
        <form className="code-form" onSubmit={submit} noValidate>
          <label htmlFor="code" className="visually-hidden">Code de séance</label>
          <input id="code" name="code" inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={12}
            value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(null); }} placeholder="CODE" aria-describedby={error ? 'code-err' : undefined} />
          <button className="btn btn-primary btn-block" type="submit">Accéder à la séance</button>
          {error && <p id="code-err" className="error" role="alert">{error}</p>}
        </form>
        <p className="note">Aucun nom demandé. Aucune installation.</p>
      </main>
    </div>
  );
}
