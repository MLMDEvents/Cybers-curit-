import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { Home } from './pages/Home';
import { Participant } from './pages/Participant';

// La régie et la projection sont chargées à part : le téléphone ne télécharge que sa vue.
const Regie = lazy(() => import('./pages/Regie').then((m) => ({ default: m.Regie })));
const Screen = lazy(() => import('./pages/Screen').then((m) => ({ default: m.Screen })));

function Router() {
  const path = window.location.pathname;
  const m = /^\/s\/([A-Za-z0-9]+)\/?$/.exec(path);
  if (m) return <Participant code={m[1].toUpperCase()} />;
  const e = /^\/ecran\/([A-Za-z0-9]+)\/?$/.exec(path);
  if (e) return <Screen code={e[1].toUpperCase()} />;
  if (path.startsWith('/regie')) return <Regie />;
  return <Home />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<p className="loading">Chargement…</p>}>
      <Router />
    </Suspense>
  </StrictMode>,
);
