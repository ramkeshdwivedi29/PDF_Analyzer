import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Bell, ChevronDown, Command, Menu, Moon, Search, Settings, Sparkles, Sun, X } from 'lucide-react'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { libraryNavigation, navigation } from '../../lib/content'
import { useAuth } from '../../features/auth/AuthContext'

const pageTitles: Record<string, string> = {
  '/': 'Overview', '/documents': 'My documents', '/chat': 'AI chat', '/summaries': 'Summaries',
  '/notes': 'Smart notes', '/questions': 'Question generator', '/settings': 'Settings',
}

function readTheme(): 'light' | 'dark' {
  const saved = localStorage.getItem('pagewise-theme')
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function AppShell() {
  const [theme, setTheme] = useState<'light' | 'dark'>(readTheme)
  const [menuOpen, setMenuOpen] = useState(false)
  const { user, logout } = useAuth()
  const location = useLocation()
  const title = pageTitles[location.pathname] ?? (location.pathname.startsWith('/documents/') ? 'Document viewer' : 'Pagewise')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('pagewise-theme', theme)
  }, [theme])

  useEffect(() => setMenuOpen(false), [location.pathname])

  return (
    <div className="app-shell">
      {menuOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><span /><span /><span /></div>
          <span className="brand-name">pagewise</span>
          <Button variant="ghost" size="icon" className="mobile-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X size={18} /></Button>
        </div>
        <button className="workspace-switcher">
          <div className="workspace-avatar">S</div><span className="workspace-copy"><b>Study space</b><small>Free workspace</small></span><ChevronDown size={15} className="muted" />
        </button>
        <div className="sidebar-navigation">
          <div className="sidebar-nav-group">
            <div className="nav-label">WORKSPACE</div>
            <nav className="nav-list" aria-label="Workspace">
              {navigation.map(({ label, to, icon: Icon }) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon size={18} strokeWidth={1.8} /><span>{label}</span></NavLink>)}
            </nav>
          </div>
          <div className="sidebar-nav-group sidebar-library-group">
            <div className="nav-label">YOUR LIBRARY</div>
            <nav className="nav-list" aria-label="Your library">
              {libraryNavigation.map(({ label, to, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon size={18} strokeWidth={1.8} /><span>{label}</span></NavLink>)}
            </nav>
          </div>
          <div className="sidebar-spacer" />
          <div className="sidebar-tip"><div className="tip-icon"><Sparkles size={16} /></div><strong>Your ideas, connected.</strong><p>Ask questions across your documents and find the answers that matter.</p><NavLink to="/chat" className="tip-link">Explore AI chat <span>↗</span></NavLink></div>
        </div>
        <div className="sidebar-account">
          <NavLink to="/settings" className={({ isActive }) => `nav-link settings-link ${isActive ? 'active' : ''}`}><Settings size={18} strokeWidth={1.8} /><span>Settings</span></NavLink>
          <div className="profile-row"><div className="profile-avatar">{initials(user?.name ?? '')}</div><span className="profile-copy"><b>{user?.name}</b><small>{user?.email}</small></span><button type="button" className="profile-logout" onClick={() => void logout()} aria-label="Sign out">Sign out</button></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-leading"><Button variant="ghost" size="icon" className="mobile-menu" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu size={19} /></Button><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><b>{title}</b></div></div>
          <div className="topbar-actions"><label className="search-box"><Search size={16} /><Input aria-label="Search" placeholder="Search anything..." /><kbd><Command size={11} /> K</kbd></label><Button variant="ghost" size="icon" aria-label="Notifications" className="notification-button"><Bell size={18} /><span className="notification-dot" /></Button><span className="topbar-divider" /><Button variant="ghost" size="icon" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</Button><NavLink to="/settings" className="topbar-profile" aria-label="Open profile settings"><div className="profile-avatar small">{initials(user?.name ?? '')}</div><ChevronDown size={14} className="muted" /></NavLink></div>
        </header>
        <div className="page-content"><Outlet /></div>
        <footer className="app-footer"><span>© 2026 Pagewise</span><span><i className="status-dot" /> All systems operational</span><span>Made for curious minds</span></footer>
      </main>
    </div>
  )
}

function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'U' }
