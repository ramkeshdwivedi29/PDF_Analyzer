import { useEffect, useRef, useState, type DragEvent, type ChangeEvent, type ReactNode, type FormEvent } from 'react'
import { ArrowRight, ChevronDown, FileText, MessageSquareText, Search, Settings2, Sparkles, Upload, WandSparkles, X, LoaderCircle, Trash2 } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Dialog } from '../../components/ui/Dialog'
import { Input } from '../../components/ui/Input'
import { deleteDocument, fetchDocumentStatus, fetchDocuments, uploadDocument } from '../../lib/documentsApi'
import type { StoredDocument } from '../../types'
import { useAuth } from '../auth/AuthContext'

export function DocumentsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [documents, setDocuments] = useState<StoredDocument[]>([])
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [uploadError, setUploadError] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  async function refreshDocuments(signal?: AbortSignal, showLoading = true) {
    if (showLoading) setLoading(true)
    setLoadError('')
    try {
      const result = await fetchDocuments(signal)
      setDocuments(result.items)
      setTotal(result.total)
    } catch (error) {
      if (!signal?.aborted) setLoadError(error instanceof Error ? error.message : 'Could not load your documents.')
    } finally {
      if (!signal?.aborted && showLoading) setLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    void refreshDocuments(controller.signal)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!documents.some((document) => document.status === 'queued' || document.status === 'processing')) return
    const timer = window.setInterval(() => void refreshDocuments(undefined, false), 1200)
    return () => window.clearInterval(timer)
  }, [documents])

  useEffect(() => {
    if (searchParams.get('upload') === '1') {
      setUploadOpen(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  async function handleUpload(file: File) {
    setUploadError('')
    setUploadProgress(0)
    try {
      const uploaded = await uploadDocument(file, setUploadProgress)
      setDocuments((current) => [uploaded, ...current.filter((document) => document.id !== uploaded.id)])
      setTotal((current) => current + 1)
      setUploadOpen(false)
      setUploadProgress(null)
      try {
        const liveStatus = await fetchDocumentStatus(uploaded.id)
        setDocuments((current) => current.map((document) => document.id === uploaded.id ? {
          ...document,
          status: liveStatus.status,
          processing_progress: liveStatus.completed_pages,
          processing_stage: liveStatus.stage === 'ocr' ? 'ocr' : 'extracting',
          pages_with_text: liveStatus.pages_with_text,
          ocr_status: liveStatus.ocr_status,
          ocr_pages_total: liveStatus.ocr_pages_total,
          ocr_pages_processed: liveStatus.ocr_pages_processed,
          ocr_pages_failed: liveStatus.ocr_pages_failed,
          processing_error: liveStatus.error,
        } : document))
      } catch {
        setActionError('The PDF was uploaded, but its status could not be refreshed.')
      }
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Upload failed. Please try again.')
      setUploadProgress(null)
    }
  }

  async function handleDelete(document: StoredDocument) {
    if (!window.confirm(`Delete “${document.original_filename}” and its stored PDF?`)) return
    setDeletingId(document.id)
    setActionError('')
    try {
      await deleteDocument(document.id)
      setDocuments((current) => current.filter((item) => item.id !== document.id))
      setTotal((current) => Math.max(0, current - 1))
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not delete the document.')
    } finally {
      setDeletingId(null)
    }
  }

  const visibleDocuments = documents.filter((document) => document.original_filename.toLowerCase().includes(search.toLowerCase()))

  return <div className="page-enter">
    <PageHeading overline="YOUR LIBRARY" title="My documents" subtitle="A home for all the things you're curious about." action={<Button variant="primary" onClick={() => { setUploadError(''); setUploadOpen(true) }}><Upload size={15} /> Add a document</Button>} />
    <div className="document-toolbar"><label className="toolbar-search"><Search size={16} /><Input aria-label="Find a document" placeholder="Find a document..." value={search} onChange={(event) => setSearch(event.target.value)} /></label><span className="document-count">{total} {total === 1 ? 'document' : 'documents'}</span></div>
    {loadError && <div className="inline-alert" role="alert">{loadError}<Button variant="secondary" size="sm" onClick={() => void refreshDocuments()}>Try again</Button></div>}
    {actionError && <div className="inline-alert" role="alert">{actionError}<button aria-label="Dismiss" onClick={() => setActionError('')}><X size={14} /></button></div>}
    {loading ? <div className="documents-loading" aria-live="polite"><LoaderCircle size={18} /> Loading your library…</div> : loadError ? null : visibleDocuments.length > 0 ? <div className="document-grid">{visibleDocuments.map((document, index) => <Card key={document.id} className="document-card stored-document-card"><div className="doc-card-top"><div className={`document-cover ${['violet', 'blue', 'amber', 'rose'][index % 4]}`}><FileText size={29} strokeWidth={1.4} /><span>PDF DOCUMENT</span></div><Button variant="ghost" size="icon" aria-label={`Delete ${document.original_filename}`} disabled={deletingId === document.id} onClick={() => void handleDelete(document)}>{deletingId === document.id ? <LoaderCircle size={16} className="spin" /> : <Trash2 size={16} />}</Button></div><h3 title={document.original_filename}><Link className="document-title-link" to={`/documents/${document.id}`}>{document.original_filename}</Link></h3><div className="document-meta-row"><span>{document.page_count} {document.page_count === 1 ? 'page' : 'pages'} · {formatBytes(document.file_size_bytes)}</span><StatusPill document={document} /></div><div className="doc-card-foot"><Link className="open-document-link" to={`/documents/${document.id}`}>Open document <ArrowRight size={13} /></Link><span>{formatDate(document.created_at)}</span></div></Card>)}</div> : search ? <EmptyDocuments title="No documents match that search." body="Try a different filename." /> : <EmptyDocuments title="Your library is ready for its first PDF." body="Add a document to keep it here. PDF files up to 50 MB are supported." action={<Button variant="primary" onClick={() => setUploadOpen(true)}><Upload size={15} /> Choose a PDF</Button>} />}
    {uploadProgress !== null && <div className="upload-progress-card" role="status"><div className="progress-copy"><LoaderCircle size={15} className="spin" /><span>Uploading your PDF</span><b>{uploadProgress}%</b></div><div className="progress-track"><span style={{ width: `${uploadProgress}%` }} /></div></div>}
    <Dialog open={uploadOpen} onClose={() => setUploadOpen(false)} title="Add a document"><UploadDropzone onSelect={(file) => void handleUpload(file)} error={uploadError} /></Dialog>
  </div>
}

function UploadDropzone({ onSelect, error }: { onSelect: (file: File) => void; error: string }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [invalidFile, setInvalidFile] = useState('')

  function chooseFile(file?: File) {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setInvalidFile('Choose a file with a .pdf extension.')
      return
    }
    if (file.size > 50 * 1024 * 1024) {
      setInvalidFile('This file is larger than the 50 MB upload limit.')
      return
    }
    setInvalidFile('')
    onSelect(file)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    chooseFile(event.dataTransfer.files[0])
  }

  function onInput(event: ChangeEvent<HTMLInputElement>) {
    chooseFile(event.target.files?.[0])
    event.target.value = ''
  }

  return <div className={`upload-dropzone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
    <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="visually-hidden" aria-label="Choose PDF file" onChange={onInput} />
    <div className="upload-symbol"><Upload size={21} /></div><h3>Bring a PDF into your library</h3><p>Drop your file here, or choose one from your computer.</p>
    <Button variant="secondary" onClick={() => inputRef.current?.click()}>Choose PDF</Button><span className="upload-limit">PDF only · Up to 50 MB</span>
    {(invalidFile || error) && <div className="upload-error" role="alert">{invalidFile || error}</div>}
  </div>
}

function EmptyDocuments({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <Card className="documents-empty"><div className="empty-doc-icon"><FileText size={22} /></div><h2>{title}</h2><p>{body}</p>{action}</Card>
}

function StatusPill({ document }: { document: StoredDocument }) {
  const label = document.status === 'ready'
    ? document.ocr_status === 'partial' ? `OCR partial · ${document.ocr_pages_failed} failed` : document.ocr_status === 'complete' ? `OCR complete · ${document.ocr_pages_total} pages` : 'Text ready'
    : document.status === 'processing'
      ? document.ocr_status === 'processing' ? `OCR ${document.ocr_pages_processed}/${document.ocr_pages_total}` : `Reading ${document.processing_progress}/${document.page_count}`
      : document.status === 'queued' ? 'Queued' : document.status === 'failed' ? 'Needs attention' : document.status === 'deleting' ? 'Deleting' : 'Stored'
  return <span className={`document-status status-${document.status}`}><i />{label}</span>
}

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))
}


export function SettingsPage() {
  const { user, updateProfile, claimLegacyData } = useAuth()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(user?.name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [claimToken, setClaimToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { setName(user?.name ?? ''); setEmail(user?.email ?? '') }, [user])
  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try { await updateProfile(name, email); setEditing(false); setNotice('Your profile has been updated.') }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : 'Could not update your profile.') }
    finally { setBusy(false) }
  }
  async function importLegacy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try { const result = await claimLegacyData(claimToken); setClaimToken(''); setNotice(`${result.message} ${result.documents_migrated} documents and ${result.related_records_migrated} related records migrated.`) }
    catch (claimError) { setError(claimError instanceof Error ? claimError.message : 'Could not migrate the existing library.') }
    finally { setBusy(false) }
  }
  const avatar = (user?.name ?? 'U').split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
  return <div className="page-enter"><PageHeading overline="MAKE IT YOURS" title="Settings" subtitle="A few details to make this space feel like yours." />{(notice || error) && <div className={error ? 'inline-alert' : 'settings-notice'} role="status">{error || notice}</div>}<div className="settings-grid"><Card className="settings-card"><div className="settings-card-head"><div className="settings-symbol"><Settings2 size={18} /></div><div><h2>Preferences</h2><p>Small things that shape your workspace.</p></div></div><SettingRow title="Appearance" detail="Choose your preferred color theme" trailing={<span className="setting-control">Use the theme switcher <span>↗</span></span>} /><SettingRow title="Language" detail="Language used across the workspace" trailing={<button className="setting-select">English <ChevronDown size={14} /></button>} /><SettingRow title="Default summary length" detail="How much detail to start with" trailing={<button className="setting-select">Balanced <ChevronDown size={14} /></button>} /></Card><Card className="settings-card account-card"><div className="settings-card-head"><div className="settings-symbol blush"><MessageSquareText size={18} /></div><div><h2>Your account</h2><p>Profile details for this workspace.</p></div></div>{editing ? <form className="profile-edit-form" onSubmit={(event) => void saveProfile(event)}><label>Name<Input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label><label>Email<Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required /></label><div><Button variant="primary" size="sm" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button><Button variant="secondary" size="sm" type="button" onClick={() => setEditing(false)}>Cancel</Button></div></form> : <div className="account-profile"><div className="profile-avatar account-avatar">{avatar}</div><div><strong>{user?.name}</strong><span>{user?.email}</span></div><Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Edit profile</Button></div>}<div className="account-note"><Sparkles size={15} /><span>Your profile and reading history belong to this account.</span></div></Card></div><Card className="settings-card legacy-claim-card"><div className="settings-card-head"><div className="settings-symbol blush"><FileText size={18} /></div><div><h2>Import your existing library</h2><p>Attach documents uploaded before accounts were enabled to this account.</p></div></div><form className="legacy-claim-form" onSubmit={(event) => void importLegacy(event)}><label>One-time migration token<Input type="password" autoComplete="off" value={claimToken} onChange={(event) => setClaimToken(event.target.value)} required minLength={20} maxLength={256} placeholder="Paste the token configured by your administrator" /></label><Button variant="secondary" type="submit" disabled={busy || claimToken.length < 20}>{busy ? 'Importing…' : 'Import legacy documents'}</Button></form><p className="legacy-claim-help">The token is configured in the backend environment as LEGACY_DATA_CLAIM_TOKEN. It is used once and never stored in this browser.</p></Card><div className="settings-footnote"><WandSparkles size={15} /><span>Your account keeps your documents, chats, and study materials private.</span></div></div>
}

function PageHeading({ overline, title, subtitle, action }: { overline: string; title: string; subtitle: string; action?: React.ReactNode }) { return <div className="page-heading-row"><div><div className="eyebrow"><span className="eyebrow-line" /> {overline}</div><h1>{title}</h1><p className="page-subtitle">{subtitle}</p></div>{action}</div> }

function SettingRow({ title, detail, trailing }: { title: string; detail: string; trailing: React.ReactNode }) { return <div className="setting-row"><div><strong>{title}</strong><span>{detail}</span></div>{trailing}</div> }


