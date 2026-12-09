"""
KiranaMind AI — Multi-Modal AI Endpoints
Voice Billing, Wholesaler Bill Scanner, Khata Handwritten OCR, and Conversational Copilot.
"""

import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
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
)
from app.services.ai_service import (
    parse_voice_to_bill,
    parse_wholesaler_bill,
    parse_khata_sheet,
    answer_store_query,
)
from app.services.intelligence import recalculate_customer_risk, utcnow_naive
from app.auth import get_active_owner_id

router = APIRouter(prefix="/api/v1/ai", tags=["AI Multi-Modal"])


@router.post("/voice-billing", response_model=VoiceParseResponse)
def voice_billing_parse(
    payload: VoiceParseRequest,
    db: Session = Depends(get_db),
    owner_id: Optional[int] = Depends(get_active_owner_id),
):
    """
    Parses natural Hindi/Hinglish/English spoken input into structured bill items.
    """
    if not payload.audio_text or not payload.audio_text.strip():
        raise HTTPException(status_code=400, detail="Voice transcript cannot be empty")

    return parse_voice_to_bill(payload.audio_text, db, owner_id=owner_id)


@router.post("/scan-bill", response_model=BillScanResponse)
async def scan_wholesaler_bill(
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    owner_id: Optional[int] = Depends(get_active_owner_id),
):
    """
    Uploads or parses a wholesaler printed invoice via VLM OCR.
    """
    file_name = file.filename if file and file.filename else "sample_wholesaler_bill.jpg"
    parsed_data = parse_wholesaler_bill(file_name, db)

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
    owner_id: Optional[int] = Depends(get_active_owner_id),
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
        mrp = float(item.mrp) if item.mrp is not None else round(cost_price * 1.2, 2)
        category = (item.category or "Grocery").strip() or "Grocery"
        unit = (item.unit or "pkt").strip() or "pkt"

        pq = db.query(Product).filter(Product.name.ilike(name))
        if owner_id is not None:
            pq = pq.filter(Product.owner_id == owner_id)
        product = pq.first()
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
    owner_id: Optional[int] = Depends(get_active_owner_id),
):
    """
    Parses messy handwritten Khata page photo into structured ledger entries.
    """
    file_name = file.filename if file and file.filename else "handwritten_khata.jpg"
    parsed_data = parse_khata_sheet(file_name, db)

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
    owner_id: Optional[int] = Depends(get_active_owner_id),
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
        cq = db.query(Customer)
        if owner_id is not None:
            cq = cq.filter(Customer.owner_id == owner_id)
        customer = cq.filter(Customer.name.ilike(name)).first()
        if not customer:
            customer = cq.filter(Customer.name.ilike(f"{name}%")).first()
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
    owner_id: Optional[int] = Depends(get_active_owner_id),
):
    """
    Conversational Store Copilot (Speech-to-SQL & Business Advisor)
    Answers questions about profits, sales, dead stock, and pending khata.
    """
    if not payload.message or not payload.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    return answer_store_query(payload.message, db, owner_id=owner_id)
