import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, Clock3, FilePlus2, FileText, MessageSquareText, Sparkles, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { fetchDocuments } from '../../lib/documentsApi'
import type { StoredDocument } from '../../types'
import { useAuth } from '../auth/AuthContext'

export function DashboardPage() {
  const [documents, setDocuments] = useState<StoredDocument[]>([])
  const [documentsLoading, setDocumentsLoading] = useState(true)
  const { user } = useAuth()

  useEffect(() => {
    const controller = new AbortController()
    fetchDocuments(controller.signal).then((result) => setDocuments(result.items)).catch(() => setDocuments([])).finally(() => setDocumentsLoading(false))
    return () => controller.abort()
  }, [])

  return <div className="page-enter">
    <div className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line" /> {new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date()).toUpperCase()}</div><h1>Welcome, {user?.name.split(' ')[0]} <span className="wave">✳</span></h1><p className="page-subtitle">A little clarity goes a long way. Pick up where you left off.</p></div><Link to="/documents?upload=1" className="button button-primary button-md new-doc-button"><FilePlus2 size={17} /> Add a document <span className="button-plus">+</span></Link></div>
    <section className="hero-card">
      <div className="hero-orb orb-one" /><div className="hero-orb orb-two" />
      <div className="hero-copy"><div className="hero-kicker"><Sparkles size={14} /> YOUR READING SPACE</div><h2>Make room for<br />better thinking.</h2><p>Bring your documents together. Find the thread, follow the idea, and see the bigger picture.</p><Link to="/documents" className="hero-cta">Explore your library <ArrowRight size={16} /></Link></div>
      <div className="hero-art" aria-hidden="true"><div className="art-halo" /><div className="paper paper-back"><i /><i /><i /></div><div className="paper paper-front"><div className="paper-kicker">FIELD NOTES · 04</div><div className="paper-heading">Ideas worth<br />keeping close.</div><div className="paper-rule" /><div className="paper-line line-long" /><div className="paper-line" /><div className="paper-line line-short" /><div className="paper-stamp"><Sparkles size={16} /></div></div><div className="art-chip"><div className="chip-icon"><Zap size={14} fill="currentColor" /></div><span><b>A thought, gathered</b><small>ready when you are</small></span><ArrowUpRight size={14} /></div><div className="art-spark spark-a">✳</div><div className="art-spark spark-b">✦</div></div>
    </section>
    <section className="stats-grid" aria-label="Workspace overview">
      <StatCard icon={FileText} tone="lavender" label="PDFs in your library" value={documentsLoading ? '…' : String(documents.length)} foot="Your reading, all in one place" />
      <StatCard icon={MessageSquareText} tone="mint" label="AI questions asked" value="—" foot="Available with AI chat" />
      <StatCard icon={Clock3} tone="peach" label="Study time saved" value="—" foot="Available after document analysis" />
    </section>
    <div className="dashboard-lower">
      <Card className="recent-card"><div className="section-heading"><div><div className="section-overline">YOUR LIBRARY</div><h2>Recently added</h2></div><Link to="/documents" className="text-link">View all <ArrowRight size={15} /></Link></div><div className="recent-list">{documentsLoading ? <div className="dashboard-library-empty">Loading your library…</div> : documents.length ? documents.slice(0, 3).map((doc, index) => <div className="recent-item" key={doc.id}><div className={`document-icon ${['violet', 'blue', 'amber'][index]}`}><FileText size={19} strokeWidth={1.7} /></div><div className="recent-doc-copy"><b>{doc.original_filename}</b><span>PDF document · {doc.page_count} {doc.page_count === 1 ? 'page' : 'pages'}</span></div><span className="recent-date">{formatShortDate(doc.created_at)}</span></div>) : <div className="dashboard-library-empty">Your recent PDFs will show up here.<Link to="/documents?upload=1">Add a document <ArrowRight size={13} /></Link></div>}</div></Card>
      <Card className="activity-card"><div className="section-heading"><div><div className="section-overline">YOUR READING SPACE</div><h2>Room to explore</h2></div><div className="stat-icon lavender"><Sparkles size={17} /></div></div><div className="dashboard-insight"><div className="insight-mark"><Zap size={16} /></div><div><b>One document at a time.</b><p>Upload a PDF to begin building your library. Summaries, chat, and study tools will become available in later phases.</p><Link to="/documents?upload=1">Add your first PDF <ArrowRight size={14} /></Link></div></div></Card>
    </div>
    <div className="dashboard-bottom-note"><span className="bottom-note-icon"><Sparkles size={15} /></span><span><b>A thought to take with you</b> &nbsp;Small steps through a big idea still move you forward.</span><span className="note-source">A gentle reminder</span></div>
  </div>
}

function StatCard({ icon: Icon, tone, label, value, foot }: { icon: typeof FileText; tone: string; label: string; value: string; foot: string }) {
  return <Card className="stat-card"><div className="stat-top"><div className={`stat-icon ${tone}`}><Icon size={18} /></div>{value !== '—' && <span className="stat-change"><ArrowUpRight size={13} /> In your space</span>}</div><div className="stat-value">{value}</div><div className="stat-label">{label}</div><div className="stat-foot">{foot}</div></Card>
}

function formatShortDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(value))
}
