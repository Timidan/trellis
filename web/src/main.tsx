import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Link, Route, Switch, useLocation } from 'wouter'
import { Users } from '@phosphor-icons/react'
import '@fontsource-variable/reddit-sans'
import '@fontsource-variable/reddit-mono'
import './styles.css'
import { Home } from './Home'
import { CallPage, TraderPage } from './Pages'
import { Traders } from './Picks'
import { PodPage } from './Pod'
import { usePicks, useTitle } from './format'
import { Logo } from './Logo'

function Header() {
  const [path] = useLocation()
  const { ids, sample } = usePicks()
  const nav = (href: string, label: string) => (
    <Link href={href} className={`nav${path === href ? ' on' : ''}`} aria-current={path === href ? 'page' : undefined}>{label}</Link>
  )
  return (
    <header className="top">
      <a href="#content" className="skip">Skip to content</a>
      <div className="top-in">
        <Link href="/" className="mark" aria-label="Trellis home">
          <Logo />
        </Link>
        <nav>{nav('/', 'Latest')}{nav('/traders', 'Traders')}</nav>
        <Centaur />
        <Link href="/you" className="btn ghost small you">
          <Users size={16} /> {sample ? 'Sample pod' : `Your pod (${ids.length})`}
        </Link>
      </div>
    </header>
  )
}

function Centaur() {
  return (
    <a className="credit" href="https://www.centaur.io" target="_blank" rel="noreferrer" aria-label="Data by Centaur">
      <span className="by">Data by</span> <img src="/centaur.svg" alt="" width="73" height="22" />
    </a>
  )
}

function NotFound() {
  useTitle('Page not found | Trellis')
  return <div className="page"><p>Page not found. <Link href="/">Back to the latest calls</Link>.</p></div>
}

function App() {
  return (
    <>
      <Header />
      <div id="content" tabIndex={-1}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/t/:id">{p => <CallPage id={p.id} />}</Route>
        <Route path="/traders" component={Traders} />
        <Route path="/traders/:id">{p => <TraderPage id={p.id} />}</Route>
        <Route path="/you">{() => <PodPage />}</Route>
        <Route path="/s/:ids">{p => <PodPage shared={p.ids} />}</Route>
        <Route component={NotFound} />
      </Switch>
      </div>
      <footer className="foot">
        <div className="top-in">
          <span className="foot-credit"><Centaur /> Not affiliated with or endorsed by Centaur.</span>
          <span>Informational only, not financial advice. Past results don&apos;t predict future ones.</span>
        </div>
      </footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
