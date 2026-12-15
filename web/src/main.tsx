import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Link, Route, Switch, useLocation } from 'wouter'
import { Users } from '@phosphor-icons/react'
import '@fontsource-variable/archivo/wdth.css'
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
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden><path d="M3 22h26" stroke="#3a3a3a" strokeWidth="2.5" /><circle cx="8" cy="22" r="5" fill="#335af7" /><circle cx="18" cy="22" r="3.5" fill="#fafafa" /><circle cx="25" cy="22" r="3.5" fill="#a1a1a1" /></svg>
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
