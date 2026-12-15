import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Link, Route, Switch, useLocation } from 'wouter'
import { Users } from '@phosphor-icons/react'
import '@fontsource-variable/spline-sans'
import '@fontsource-variable/spline-sans-mono'
import './styles.css'
import { Home } from './Home'
import { CallPage, TraderPage } from './Pages'
import { Traders, YourTraders } from './Picks'
import { usePicks } from './format'

function Header() {
  const [path] = useLocation()
  const { ids, sample } = usePicks()
  const nav = (href: string, label: string) => (
    <Link href={href} className={`nav${path === href ? ' on' : ''}`} aria-current={path === href ? 'page' : undefined}>{label}</Link>
  )
  return (
    <header className="top">
      <div className="top-in">
        <Link href="/" className="mark" aria-label="Trellis home">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d="M12 3 21 12 12 21 3 12Z M7.5 7.5 16.5 16.5 M16.5 7.5 7.5 16.5" fill="none" className="mark-lattice" strokeWidth="1.8" strokeLinejoin="round" /><circle className="mark-dot" cx="12" cy="3.2" r="2.6" /></svg>
          Trellis
        </Link>
        <nav>{nav('/', 'Latest')}{nav('/traders', 'Traders')}</nav>
        <Link href={sample ? '/traders' : '/you'} className="btn ghost small you">
          <Users size={16} /> Your traders{sample ? '' : ` (${ids.length})`}
        </Link>
      </div>
    </header>
  )
}

function App() {
  return (
    <>
      <Header />
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/t/:id">{p => <CallPage id={p.id} />}</Route>
        <Route path="/traders" component={Traders} />
        <Route path="/traders/:id">{p => <TraderPage id={p.id} />}</Route>
        <Route path="/you">{() => <YourTraders />}</Route>
        <Route path="/s/:ids">{p => <YourTraders shared={p.ids} />}</Route>
        <Route><div className="page"><p>Page not found. <Link href="/">Back to the latest calls</Link>.</p></div></Route>
      </Switch>
      <footer className="foot">
        <div className="top-in">
          <span>Trade data by <a href="https://www.centaur.io" target="_blank" rel="noreferrer">Centaur</a>. Not affiliated with or endorsed by Centaur.</span>
          <span>Informational only. Not financial advice.</span>
        </div>
      </footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
