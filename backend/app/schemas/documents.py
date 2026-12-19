from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class DocumentResponse(BaseModel):
    id: str
    original_filename: str
    file_size_bytes: int
    page_count: int
    sha256: str
    status: Literal["uploaded", "queued", "processing", "ready", "failed", "deleting"]
    processing_progress: int = 0
    processing_stage: Literal["extracting", "ocr", "complete", "failed"] = "extracting"
    pages_with_text: int = 0
    ocr_status: Literal["pending", "processing", "complete", "partial", "not_needed", "failed"] = "pending"
    ocr_pages_total: int = 0
    ocr_pages_processed: int = 0
    ocr_pages_failed: int = 0
    processing_error: str | None = None
    created_at: datetime

    model_config = ConfigDict(extra="ignore")


class DocumentListResponse(BaseModel):
    items: list[DocumentResponse]
    total: int
    limit: int
    offset: int


class DocumentStatusResponse(BaseModel):
    id: str
    status: Literal["uploaded", "queued", "processing", "ready", "failed", "deleting"]
    stage: Literal["stored", "queued", "extracting", "ocr", "ready", "failed", "deleting"]
    completed_pages: int = 0
    total_pages: int = 0
    pages_with_text: int = 0
    ocr_status: Literal["pending", "processing", "complete", "partial", "not_needed", "failed"] = "pending"
    ocr_pages_total: int = 0
    ocr_pages_processed: int = 0
    ocr_pages_failed: int = 0
    message: str
    error: str | None = None


class DocumentPageResponse(BaseModel):
    document_id: str
    page_number: int
    text: str
    text_source: Literal["native", "ocr", "none"]
    has_text: bool
    ocr_attempted: bool = False
    ocr_error: str | None = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class DocumentChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=8)
    conversation_id: str | None = Field(default=None, pattern=r"^[a-fA-F0-9]{24}$")


class ChatSource(BaseModel):
    page_number: int = Field(ge=1)
    excerpt: str = Field(max_length=360)


class DocumentChatResponse(BaseModel):
    answer: str
    sources: list[ChatSource] = Field(default_factory=list)
    conversation_id: str


class ConversationMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    sources: list[ChatSource] = Field(default_factory=list)
    created_at: datetime


class ConversationSummary(BaseModel):
    id: str
    document_id: str
    title: str
    message_count: int
    created_at: datetime
    updated_at: datetime


class ConversationDetail(ConversationSummary):
    messages: list[ConversationMessage]
