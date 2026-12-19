import type { ArtifactType, ChatTurn, DocumentChatResponse, DocumentList, DocumentStatus, ExtractedPage, GeneratedArtifact, GeneratedArtifactList, GeneratedNotes, GeneratedQuestions, GeneratedSummary, StoredDocument } from '../types'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1'
export const getDocumentFileUrl = (id: string) => `${API_BASE_URL}/documents/${encodeURIComponent(id)}/file`

async function readError(response: Response): Promise<string> {
  if (response.status === 401) window.dispatchEvent(new Event('pagewise:unauthorized'))
  try {
    const payload = await response.json() as { error?: { message?: string }; detail?: string }
    return payload.error?.message ?? payload.detail ?? `Request failed (${response.status}).`
  } catch {
    return `Request failed (${response.status}).`
  }
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<T>
}

export async function fetchDocuments(signal?: AbortSignal): Promise<DocumentList> {
  const response = await fetch(`${API_BASE_URL}/documents`, { signal, credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<DocumentList>
}

export async function fetchDocument(id: string, signal?: AbortSignal): Promise<StoredDocument> {
  const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(id)}`, { signal, credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<StoredDocument>
}

export async function fetchDocumentStatus(id: string, signal?: AbortSignal): Promise<DocumentStatus> {
  const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(id)}/status`, { signal, credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<DocumentStatus>
}

export async function fetchPageText(id: string, pageNumber: number, signal?: AbortSignal): Promise<ExtractedPage> {
  const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(id)}/pages/${pageNumber}`, { signal, credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<ExtractedPage>
}

export async function askDocumentQuestion(id: string, question: string, history: ChatTurn[], conversationId?: string): Promise<DocumentChatResponse> {
  return postJson(`/documents/${encodeURIComponent(id)}/chat`, { question, history, conversation_id: conversationId })
}

export type StoredConversation = { id: string; document_id: string; title: string; message_count: number; created_at: string; updated_at: string }
export type StoredConversationDetail = StoredConversation & { messages: (ChatTurn & { sources?: { page_number: number; excerpt: string }[]; created_at: string })[] }
export async function fetchConversations(id: string, signal?: AbortSignal): Promise<StoredConversation[]> {
  const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(id)}/conversations`, { signal, credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<StoredConversation[]>
}
export async function fetchConversation(id: string, conversationId: string, signal?: AbortSignal): Promise<StoredConversationDetail> {
  const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(id)}/conversations/${encodeURIComponent(conversationId)}`, { signal, credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<StoredConversationDetail>
}

export async function fetchGeneratedArtifacts<T>(id: string, type: ArtifactType, signal?: AbortSignal): Promise<GeneratedArtifactList<T>> {
  const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(id)}/artifacts?type=${type}&limit=50`, { signal, credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<GeneratedArtifactList<T>>
}

export async function generateSummary(id: string, config: { summary_type: 'short' | 'detailed' | 'sections'; length: 'concise' | 'balanced' | 'comprehensive' }): Promise<GeneratedArtifact<GeneratedSummary>> {
  return postJson(`/documents/${encodeURIComponent(id)}/summaries`, config)
}

export async function generateNotes(id: string, config: { style: 'study' | 'exam'; length: 'concise' | 'balanced' | 'comprehensive' }): Promise<GeneratedArtifact<GeneratedNotes>> {
  return postJson(`/documents/${encodeURIComponent(id)}/notes`, config)
}

export async function generateQuestions(id: string, config: { count: number; difficulty: 'easy' | 'medium' | 'hard'; question_types: ('multiple_choice' | 'short_answer' | 'long_answer')[] }): Promise<GeneratedArtifact<GeneratedQuestions>> {
  return postJson(`/documents/${encodeURIComponent(id)}/questions`, config)
}

export async function uploadDocument(file: File, onProgress: (percent: number) => void): Promise<StoredDocument> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `${API_BASE_URL}/documents`)
    request.withCredentials = true
    request.responseType = 'json'
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    }
    request.onerror = () => reject(new Error('Could not reach the document service. Check that the backend is running.'))
    request.onabort = () => reject(new Error('Upload was cancelled.'))
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve(request.response as StoredDocument)
        return
      }
      if (request.status === 401) window.dispatchEvent(new Event('pagewise:unauthorized'))
      const payload = request.response as { error?: { message?: string }; detail?: string } | null
      reject(new Error(payload?.error?.message ?? payload?.detail ?? `Upload failed (${request.status}).`))
    }
    const body = new FormData()
    body.append('file', file, file.name)
    request.send(body)
  })
}

export async function deleteDocument(id: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' })
  if (!response.ok) throw new Error(await readError(response))
}
