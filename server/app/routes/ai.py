"""
KiranaMind AI — Multi-Modal AI Endpoints
Voice Billing, Wholesaler Bill Scanner, Khata Handwritten OCR, and Conversational Copilot.
"""

import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session
from app.config import get_settings
from app.database import get_db
from app.models import Product, Customer, KhataTransaction, BillScanRecord
from app.schemas import (
    VoiceParseRequest,
    VoiceParseResponse,
    BillScanResponse,
    ApplyBillRequest,
    KhataScanResponse,
    ApplyKhataRequest,
    AIChatRequest,
    AIChatResponse,
    AIStatusResponse,
)
from app.services.ai_service import (
    VisionConfigurationError,
    VisionRequestError,
    parse_voice_to_bill,
    transcribe_audio_with_gemini,
    parse_wholesaler_bill,
    parse_khata_sheet,
    answer_store_query,
    get_ai_runtime_status,
)
from app.services.intelligence import recalculate_customer_risk, utcnow_naive
from app.auth import get_active_owner_id

router = APIRouter(prefix="/api/v1/ai", tags=["AI Multi-Modal"])

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_AUDIO_TYPES = {
    "audio/webm",
    "audio/ogg",
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/wav",
    "audio/x-wav",
}


def _has_expected_image_signature(mime_type: str, content: bytes) -> bool:
    """Check the inexpensive, unambiguous file signatures before sending it upstream."""
    if mime_type == "image/jpeg":
        return content.startswith(b"\xff\xd8\xff")
    if mime_type == "image/png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if mime_type == "image/webp":
        return len(content) >= 12 and content.startswith(b"RIFF") and content[8:12] == b"WEBP"
    return False


async def _read_bounded_upload(file: Optional[UploadFile], missing_detail: str) -> tuple[str, bytes]:
    if not file:
        raise HTTPException(status_code=400, detail=missing_detail)
    mime_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    max_size = get_settings().max_upload_size_mb * 1024 * 1024
    chunks = []
    received_size = 0
    while chunk := await file.read(1024 * 1024):
        received_size += len(chunk)
        if received_size > max_size:
            raise HTTPException(status_code=413, detail=f"File must be at most {get_settings().max_upload_size_mb} MB")
        chunks.append(chunk)
    content = b"".join(chunks)
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded file is empty")
    return mime_type, content


async def _read_uploaded_image(file: Optional[UploadFile]) -> tuple[str, bytes]:
    if not file:
        raise HTTPException(status_code=400, detail="An image file is required")
    raw_mime = (file.content_type or "").split(";", 1)[0].strip().lower()
    if raw_mime not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=415, detail="Use a JPG, PNG, or WebP image")

    mime_type, content = await _read_bounded_upload(file, "An image file is required")
    if not _has_expected_image_signature(mime_type, content):
        raise HTTPException(status_code=415, detail="The file contents do not match its image type")
    return mime_type, content


async def _read_uploaded_audio(file: Optional[UploadFile]) -> tuple[str, bytes]:
    if not file:
        raise HTTPException(status_code=400, detail="An audio file is required")
    raw_mime = (file.content_type or "").split(";", 1)[0].strip().lower()
    if raw_mime not in ALLOWED_AUDIO_TYPES:
        raise HTTPException(status_code=415, detail="Use a WebM, OGG, MP3, MP4, or WAV audio clip")
    return await _read_bounded_upload(file, "An audio file is required")


@router.get("/status", response_model=AIStatusResponse)
def ai_runtime_status():
    """Expose non-secret local AI readiness for the scanner screens and setup checks."""
    return get_ai_runtime_status()


@router.post("/voice-billing", response_model=VoiceParseResponse)
def voice_billing_parse(
    payload: VoiceParseRequest,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """
    Parses natural Hindi/Hinglish/English spoken input into structured bill items.
    """
    if not payload.audio_text or not payload.audio_text.strip():
        raise HTTPException(status_code=400, detail="Voice transcript cannot be empty")

    return parse_voice_to_bill(payload.audio_text, db, owner_id=owner_id)


@router.post("/voice-billing/audio", response_model=VoiceParseResponse)
async def voice_billing_audio_parse(
    file: Optional[UploadFile] = File(None),
    language: str = Form("hinglish"),
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """
    Transcribes uploaded voice audio via Gemini (cloud) and parses it into bill line items.
    """
    mime_type, audio_bytes = await _read_uploaded_audio(file)
    try:
        transcript = transcribe_audio_with_gemini(audio_bytes, mime_type, language=language)
    except VisionConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except VisionRequestError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if not transcript.strip():
        return VoiceParseResponse(original_text="", items=[], total_amount=0.0, confidence_score=0.0)
    return parse_voice_to_bill(transcript, db, owner_id=owner_id)


@router.post("/scan-bill", response_model=BillScanResponse)
async def scan_wholesaler_bill(
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """
    Uploads or parses a wholesaler printed invoice via VLM OCR.
    """
    mime_type, image_bytes = await _read_uploaded_image(file)
    file_name = file.filename or "wholesaler_bill"
    try:
        parsed_data = parse_wholesaler_bill(image_bytes, mime_type)
    except VisionConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except VisionRequestError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    scan_rec = BillScanRecord(
        owner_id=owner_id,
        scan_type="wholesaler_bill",
        file_name=file_name,
        supplier_name=parsed_data["supplier_name"],
        bill_number=parsed_data["bill_number"],
        total_amount=parsed_data["total_amount"],
        parsed_data_json=json.dumps(parsed_data),
        status="completed",
        created_at=utcnow_naive(),
    )
    db.add(scan_rec)
    db.commit()

    return parsed_data


@router.post("/scan-bill/apply")
def apply_bill_to_inventory(
    payload: ApplyBillRequest,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """
    Applies the scanned bill items directly into the store's inventory:
    increments stock and updates cost prices.
    """
    now = utcnow_naive()
    updated_count = 0
    created_count = 0

    for item in payload.items:
        name = item.product_name.strip()
        qty = float(item.quantity)
        cost_price = float(item.cost_price)
        mrp = float(item.mrp)
        category = (item.category or "Grocery").strip() or "Grocery"
        unit = (item.unit or "pkt").strip() or "pkt"

        product = db.query(Product).filter(Product.name.ilike(name), Product.owner_id == owner_id).first()
        if product:
            product.stock = round(product.stock + qty, 2)
            product.cost_price = cost_price
            if mrp > 0:
                product.sell_price = mrp
            product.updated_at = now
            updated_count += 1
        else:
            new_p = Product(
                owner_id=owner_id,
                name=name,
                category=category,
                stock=qty,
                unit=unit,
                cost_price=cost_price,
                sell_price=mrp,
                min_stock=5.0,
                created_at=now,
                updated_at=now,
            )
            db.add(new_p)
            created_count += 1

    db.commit()
    return {
        "status": "success",
        "message": f"Inventory updated! {updated_count} products updated, {created_count} new products created.",
        "updated_count": updated_count,
        "created_count": created_count,
    }


@router.post("/scan-khata", response_model=KhataScanResponse)
async def scan_handwritten_khata(
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """
    Parses messy handwritten Khata page photo into structured ledger entries.
    """
    mime_type, image_bytes = await _read_uploaded_image(file)
    file_name = file.filename or "khata_sheet"
    try:
        parsed_data = parse_khata_sheet(image_bytes, mime_type)
    except VisionConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except VisionRequestError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    scan_rec = BillScanRecord(
        owner_id=owner_id,
        scan_type="khata_sheet",
        file_name=file_name,
        total_amount=parsed_data["total_given"],
        parsed_data_json=json.dumps(parsed_data),
        status="completed",
        created_at=utcnow_naive(),
    )
    db.add(scan_rec)
    db.commit()

    return parsed_data


@router.post("/scan-khata/apply")
def apply_khata_entries(
    payload: ApplyKhataRequest,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """
    Applies confirmed handwritten Khata entries into Customer ledgers.
    """
    now = utcnow_naive()
    applied_count = 0
    created_customers = 0

    for entry in payload.entries:
        tx_type = (entry.type or "GIVEN").strip().upper()
        if tx_type not in {"GIVEN", "RECEIVED"}:
            raise HTTPException(status_code=400, detail=f"Invalid entry type '{entry.type}'")

        name = entry.customer_name.strip()
        customer = db.query(Customer).filter(Customer.name.ilike(name), Customer.owner_id == owner_id).first()
        if not customer:
            customer = Customer(
                owner_id=owner_id,
                name=name,
                phone="Not provided",
                pending_amount=0.0,
                credit_limit=5000.0,
                created_at=now,
            )
            db.add(customer)
            db.flush()
            created_customers += 1

        if tx_type == "GIVEN":
            customer.pending_amount = round((customer.pending_amount or 0.0) + entry.amount, 2)
        else:
            customer.pending_amount = max(0.0, round((customer.pending_amount or 0.0) - entry.amount, 2))
            customer.last_payment_date = now

        recalculate_customer_risk(customer, now=now)

        tx = KhataTransaction(
            customer_id=customer.id,
            type=tx_type,
            amount=entry.amount,
            balance_after=customer.pending_amount,
            note=entry.note or "Scanned from Khata Sheet",
            payment_mode="Udhaar" if tx_type == "GIVEN" else "Cash",
            date=now,
        )
        db.add(tx)
        applied_count += 1

    db.commit()
    return {
        "status": "success",
        "message": f"Khata updated! {applied_count} entries applied ({created_customers} new customers created).",
        "applied_count": applied_count,
        "created_customers": created_customers,
    }


@router.post("/chat", response_model=AIChatResponse)
def store_copilot_chat(
    payload: AIChatRequest,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """
    Conversational Store Copilot (Speech-to-SQL & Business Advisor)
    Answers questions about profits, sales, dead stock, and pending khata.
    """
    if not payload.message or not payload.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    return answer_store_query(
        payload.message,
        db,
        owner_id=owner_id,
        conversation_history=payload.conversation_history,
    )
