import asyncio
import logging
from datetime import datetime, timezone
from urllib.parse import quote

from bson import ObjectId
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse

from app.core.settings import get_settings
from app.api.dependencies import get_current_user
from app.schemas.documents import (
    DocumentListResponse,
    DocumentPageResponse,
    DocumentChatRequest,
    DocumentChatResponse,
    ConversationDetail,
    ConversationSummary,
    DocumentResponse,
    DocumentStatusResponse,
)
from app.services.document_jobs import queue_text_extraction
from app.services.document_storage import resolve_storage_dir, store_pdf
from app.services.document_rag import (
    DocumentHasNoTextError,
    DocumentIndexTooLargeError,
    RagResponseError,
    answer_document_question,
)
from app.services.gemini import GeminiServiceError, gemini_client

router = APIRouter(prefix="/documents", tags=["documents"], dependencies=[Depends(get_current_user)])
logger = logging.getLogger("pagewise.documents")


def _response(record: dict) -> DocumentResponse:
    return DocumentResponse(
        id=str(record["_id"]),
        original_filename=record["original_filename"],
        file_size_bytes=record["file_size_bytes"],
        page_count=record["page_count"],
        sha256=record["sha256"],
        status=record.get("status", "uploaded"),
        processing_progress=record.get("processing_progress", 0),
        processing_stage=record.get("processing_stage", "extracting"),
        pages_with_text=record.get("pages_with_text", 0),
        ocr_status=record.get("ocr_status", "pending"),
        ocr_pages_total=record.get("ocr_pages_total", 0),
        ocr_pages_processed=record.get("ocr_pages_processed", 0),
        ocr_pages_failed=record.get("ocr_pages_failed", 0),
        processing_error=record.get("processing_error"),
        created_at=record["created_at"],
    )


def _owned_document_id(value: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=404, detail="Document not found.")
    return ObjectId(value)


@router.post("", response_model=DocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(request: Request, file: UploadFile = File(...)) -> DocumentResponse:
    settings = get_settings()
    stored = await store_pdf(
        file,
        settings.storage_dir,
        settings.max_pdf_size_mb * 1024 * 1024,
        settings.max_pdf_pages,
    )
    documents = request.app.state.documents
    record = {
        **stored,
        "owner_id": request.state.owner_id,
        "status": "queued",
        "processing_progress": 0,
        "processing_stage": "extracting",
        "pages_with_text": 0,
        "ocr_status": "pending",
        "ocr_pages_total": 0,
        "ocr_pages_processed": 0,
        "ocr_pages_failed": 0,
        "created_at": datetime.now(timezone.utc),
    }
    try:
        result = await documents.insert_one(record)
        record["_id"] = result.inserted_id
        await queue_text_extraction(request.app.state.jobs, result.inserted_id)
    except Exception:
        if "_id" in record:
            await documents.delete_one({"_id": record["_id"]})
        (resolve_storage_dir(settings.storage_dir) / str(stored["stored_file_key"])).unlink(missing_ok=True)
        raise
    return _response(record)


@router.get("", response_model=DocumentListResponse)
async def list_documents(
    request: Request,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> DocumentListResponse:
    settings = get_settings()
    documents = request.app.state.documents
    query = {"owner_id": request.state.owner_id}
    total = await documents.count_documents(query)
    cursor = documents.find(query).sort("created_at", -1).skip(offset).limit(limit)
    records = [_response(record) async for record in cursor]
    return DocumentListResponse(items=records, total=total, limit=limit, offset=offset)


@router.get("/{document_id}/status", response_model=DocumentStatusResponse)
async def get_document_status(document_id: str, request: Request) -> DocumentStatusResponse:
    settings = get_settings()
    record = await request.app.state.documents.find_one(
        {"_id": _owned_document_id(document_id), "owner_id": request.state.owner_id},
        {
            "status": 1,
            "processing_progress": 1,
            "processing_stage": 1,
            "page_count": 1,
            "pages_with_text": 1,
            "ocr_status": 1,
            "ocr_pages_total": 1,
            "ocr_pages_processed": 1,
            "ocr_pages_failed": 1,
            "processing_error": 1,
        },
    )
    if record is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    current_status = record.get("status", "uploaded")
    stage = {
        "uploaded": "stored",
        "queued": "queued",
        "processing": "extracting",
        "ready": "ready",
        "failed": "failed",
        "deleting": "deleting",
    }[current_status]
    message = {
        "uploaded": "PDF stored; text extraction has not been queued yet.",
        "queued": "PDF is waiting for the text extraction worker.",
        "processing": "Extracting text page by page.",
        "ready": "Text extraction is complete.",
        "failed": "Text extraction could not be completed.",
        "deleting": "Removing the PDF and its extracted page text.",
    }[current_status]
    processing_stage = record.get("processing_stage", "extracting")
    if current_status == "processing" and processing_stage == "ocr":
        stage = "ocr"
        message = "Recognizing text on scanned pages."
    return DocumentStatusResponse(
        id=document_id,
        status=current_status,
        stage=stage,
        completed_pages=record.get("processing_progress", 0),
        total_pages=record["page_count"],
        pages_with_text=record.get("pages_with_text", 0),
        ocr_status=record.get("ocr_status", "pending"),
        ocr_pages_total=record.get("ocr_pages_total", 0),
        ocr_pages_processed=record.get("ocr_pages_processed", 0),
        ocr_pages_failed=record.get("ocr_pages_failed", 0),
        message=message,
        error=record.get("processing_error"),
    )


@router.get("/{document_id}", response_model=DocumentResponse)
async def get_document(document_id: str, request: Request) -> DocumentResponse:
    settings = get_settings()
    record = await request.app.state.documents.find_one(
        {"_id": _owned_document_id(document_id), "owner_id": request.state.owner_id}
    )
    if record is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    return _response(record)


@router.get("/{document_id}/file", response_class=FileResponse)
async def get_document_file(document_id: str, request: Request) -> FileResponse:
    settings = get_settings()
    record = await request.app.state.documents.find_one(
        {"_id": _owned_document_id(document_id), "owner_id": request.state.owner_id},
        {"stored_file_key": 1, "original_filename": 1},
    )
    if record is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    path = resolve_storage_dir(settings.storage_dir) / record["stored_file_key"]
    if not path.is_file():
        raise HTTPException(status_code=404, detail="The stored PDF file is missing.")
    filename = quote(record["original_filename"], safe="")
    return FileResponse(
        path,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename*=UTF-8''{filename}"},
    )


@router.get("/{document_id}/pages/{page_number}", response_model=DocumentPageResponse)
async def get_document_page(document_id: str, page_number: int, request: Request) -> DocumentPageResponse:
    settings = get_settings()
    document = await request.app.state.documents.find_one(
        {"_id": _owned_document_id(document_id), "owner_id": request.state.owner_id},
        {"page_count": 1, "status": 1},
    )
    if document is None or page_number < 1 or page_number > document["page_count"]:
        raise HTTPException(status_code=404, detail="Document page not found.")
    if document.get("status") != "ready":
        raise HTTPException(status_code=409, detail="Page text is not ready yet.")
    page = await request.app.state.pages.find_one(
        {"document_id": ObjectId(document_id), "owner_id": request.state.owner_id, "page_number": page_number},
        {"text": 1, "text_source": 1, "has_text": 1, "ocr_attempted": 1, "ocr_error": 1},
    )
    if page is None:
        raise HTTPException(status_code=404, detail="Extracted page text is not available.")
    return DocumentPageResponse(
        document_id=document_id,
        page_number=page_number,
        text=page["text"],
        text_source=page["text_source"],
        has_text=page["has_text"],
        ocr_attempted=page.get("ocr_attempted", False),
        ocr_error=page.get("ocr_error"),
    )


@router.get("/{document_id}/conversations", response_model=list[ConversationSummary])
async def list_document_conversations(document_id: str, request: Request) -> list[ConversationSummary]:
    owner_id = request.state.owner_id
    document = await request.app.state.documents.find_one(
        {"_id": _owned_document_id(document_id), "owner_id": owner_id}, {"_id": 1}
    )
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    records = await request.app.state.conversations.find(
        {"document_id": document["_id"], "owner_id": owner_id},
        {"title": 1, "messages": 1, "created_at": 1, "updated_at": 1},
    ).sort("updated_at", -1).limit(50).to_list(length=50)
    return [
        ConversationSummary(
            id=str(item["_id"]), document_id=document_id, title=item.get("title", "Document chat"),
            message_count=len(item.get("messages", [])), created_at=item["created_at"], updated_at=item["updated_at"],
        )
        for item in records
    ]


@router.get("/{document_id}/conversations/{conversation_id}", response_model=ConversationDetail)
async def get_document_conversation(document_id: str, conversation_id: str, request: Request) -> ConversationDetail:
    owner_id = request.state.owner_id
    object_document_id = _owned_document_id(document_id)
    if not ObjectId.is_valid(conversation_id):
        raise HTTPException(status_code=404, detail="Conversation not found.")
    conversation = await request.app.state.conversations.find_one({
        "_id": ObjectId(conversation_id), "document_id": object_document_id, "owner_id": owner_id,
    })
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return ConversationDetail(
        id=str(conversation["_id"]), document_id=document_id,
        title=conversation.get("title", "Document chat"), messages=conversation.get("messages", []),
        message_count=len(conversation.get("messages", [])),
        created_at=conversation["created_at"], updated_at=conversation["updated_at"],
    )


@router.post("/{document_id}/chat", response_model=DocumentChatResponse)
async def chat_with_document(
    document_id: str,
    payload: DocumentChatRequest,
    request: Request,
) -> DocumentChatResponse:
    settings = get_settings()
    owner_id = request.state.owner_id
    record = await request.app.state.documents.find_one(
        {"_id": _owned_document_id(document_id), "owner_id": owner_id}
    )
    if record is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    if record.get("status") != "ready":
        raise HTTPException(status_code=409, detail="Wait for document text processing to finish before asking questions.")
    if not settings.gemini_api_key or not settings.gemini_api_key.get_secret_value().strip():
        raise HTTPException(status_code=503, detail="Gemini chat is not configured. Set GEMINI_API_KEY in backend/.env.")

    conversation = None
    if payload.conversation_id:
        conversation = await request.app.state.conversations.find_one({
            "_id": ObjectId(payload.conversation_id),
            "document_id": record["_id"],
            "owner_id": owner_id,
        })
        if conversation is None:
            raise HTTPException(status_code=404, detail="Conversation not found.")
    history = (
        [{"role": turn["role"], "content": turn["content"]} for turn in conversation.get("messages", [])[-8:]]
        if conversation else [turn.model_dump() for turn in payload.history]
    )

    try:
        async with gemini_client(settings) as client:
            result = await answer_document_question(
                request.app.state.database,
                record,
                owner_id=owner_id,
                question=payload.question.strip(),
                history=history,
                client=client,
                settings=settings,
            )
    except DocumentHasNoTextError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except DocumentIndexTooLargeError as error:
        raise HTTPException(status_code=413, detail=str(error)) from error
    except RagResponseError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except GeminiServiceError as error:
        logger.warning("Gemini request failed for document %s (HTTP %s)", document_id, error.status_code)
        raise HTTPException(status_code=error.status_code, detail=error.detail) from error
    now = datetime.now(timezone.utc)
    messages = [
        {"role": "user", "content": payload.question.strip(), "sources": [], "created_at": now},
        {"role": "assistant", "content": result["answer"], "sources": result["sources"], "created_at": now},
    ]
    if conversation:
        conversation_id = conversation["_id"]
        await request.app.state.conversations.update_one(
            {"_id": conversation_id, "document_id": record["_id"], "owner_id": owner_id},
            {"$push": {"messages": {"$each": messages, "$slice": -400}}, "$set": {"updated_at": now}},
        )
    else:
        conversation_id = ObjectId()
        await request.app.state.conversations.insert_one({
            "_id": conversation_id,
            "owner_id": owner_id,
            "document_id": record["_id"],
            "title": payload.question.strip()[:120],
            "messages": messages,
            "created_at": now,
            "updated_at": now,
        })
    return DocumentChatResponse(**result, conversation_id=str(conversation_id))


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(document_id: str, request: Request) -> None:
    settings = get_settings()
    documents = request.app.state.documents
    object_id = _owned_document_id(document_id)
    owner_filter = {"_id": object_id, "owner_id": request.state.owner_id}
    record = await documents.find_one(owner_filter)
    if record is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    await documents.update_one(owner_filter, {"$set": {"status": "deleting"}})
    await request.app.state.jobs.update_many(
        {"document_id": object_id, "status": "queued"},
        {"$set": {"status": "cancelled", "updated_at": datetime.now(timezone.utc)}},
    )
    for _ in range(100):
        running_job = await request.app.state.jobs.find_one({"document_id": object_id, "status": "running"}, {"_id": 1})
        if running_job is None:
            break
        await asyncio.sleep(0.1)
    else:
        raise HTTPException(status_code=409, detail="Document processing is still stopping. Retry deletion in a moment.")

    await request.app.state.pages.delete_many({"document_id": object_id, "owner_id": owner_filter["owner_id"]})
    await request.app.state.document_chunks.delete_many({"document_id": object_id, "owner_id": owner_filter["owner_id"]})
    await request.app.state.generated_artifacts.delete_many({"document_id": object_id, "owner_id": owner_filter["owner_id"]})
    await request.app.state.conversations.delete_many({"document_id": object_id, "owner_id": owner_filter["owner_id"]})
    await request.app.state.jobs.delete_many({"document_id": object_id})
    await documents.delete_one(owner_filter)
    storage_dir = resolve_storage_dir(settings.storage_dir)
    (storage_dir / record["stored_file_key"]).unlink(missing_ok=True)
