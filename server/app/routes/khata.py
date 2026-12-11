"""
KiranaMind AI — Khata Book & Customer Udhaar Management Routes
Includes Ledger transactions, dynamic risk updates, and AI WhatsApp reminder generators.
"""

from typing import List, Optional
import urllib.parse
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Customer, KhataTransaction, User
from app.schemas import (
    CustomerCreate,
    CustomerUpdate,
    CustomerResponse,
    KhataTransactionCreate,
    KhataTransactionResponse,
)
from app.services.intelligence import recalculate_customer_risk, utcnow_naive
from app.auth import get_active_owner_id

router = APIRouter(prefix="/api/v1/khata", tags=["Khata Book"])


@router.get("/summary")
def get_khata_summary(db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    customers = db.query(Customer).filter(Customer.owner_id == owner_id).all()
    total_pending = sum(c.pending_amount for c in customers)
    high_risk_count = sum(1 for c in customers if c.trust_tier == "High Risk" or c.risk_score >= 75)
    moderate_risk = sum(
        1
        for c in customers
        if c.trust_tier == "Moderate" or (50 <= c.risk_score < 75 and c.trust_tier != "High Risk")
    )

    return {
        "total_customers": len(customers),
        "total_pending_udhaar": round(total_pending, 2),
        "high_risk_count": high_risk_count,
        "moderate_risk_count": moderate_risk,
        "safe_count": max(0, len(customers) - high_risk_count - moderate_risk),
    }


@router.get("/customers", response_model=List[CustomerResponse])
def get_customers(
    search: Optional[str] = Query(None, description="Search by name or phone"),
    tier: Optional[str] = Query(None, description="Platinum, Good, Moderate, High Risk"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    query = db.query(Customer).filter(Customer.owner_id == owner_id)
    if search:
        search_fmt = f"%{search.strip()}%"
        query = query.filter((Customer.name.ilike(search_fmt)) | (Customer.phone.ilike(search_fmt)))
    if tier and tier != "All":
        query = query.filter(Customer.trust_tier == tier)

    return query.order_by(Customer.pending_amount.desc()).offset(skip).limit(limit).all()


@router.get("/customers/{customer_id}", response_model=CustomerResponse)
def get_customer(customer_id: int, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    customer = db.query(Customer).filter(Customer.id == customer_id, Customer.owner_id == owner_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    return customer


@router.post("/customers", response_model=CustomerResponse, status_code=status.HTTP_201_CREATED)
def create_customer(cust_in: CustomerCreate, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    phone = cust_in.phone.strip()
    if db.query(Customer).filter(Customer.phone == phone, Customer.owner_id == owner_id).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A customer with this phone number already exists")
    now = utcnow_naive()
    customer = Customer(
        owner_id=owner_id,
        name=cust_in.name.strip(),
        phone=phone,
        address=cust_in.address,
        pending_amount=cust_in.pending_amount or 0.0,
        credit_limit=cust_in.credit_limit,
        created_at=now,
    )
    recalculate_customer_risk(customer, now=now)
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return customer


@router.put("/customers/{customer_id}", response_model=CustomerResponse)
def update_customer(
    customer_id: int,
    cust_in: CustomerUpdate,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    customer = db.query(Customer).filter(Customer.id == customer_id, Customer.owner_id == owner_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    if cust_in.phone is not None:
        phone = cust_in.phone.strip()
        duplicate = db.query(Customer).filter(
            Customer.phone == phone,
            Customer.owner_id == owner_id,
            Customer.id != customer_id,
        ).first()
        if duplicate:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A customer with this phone number already exists")

    for field, val in cust_in.model_dump(exclude_unset=True).items():
        if field == "phone" and val:
            val = val.strip()
        setattr(customer, field, val)
    recalculate_customer_risk(customer)

    db.commit()
    db.refresh(customer)
    return customer


@router.post("/customers/{customer_id}/transaction", response_model=KhataTransactionResponse)
def add_transaction(
    customer_id: int,
    tx_in: KhataTransactionCreate,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    customer = db.query(Customer).filter(Customer.id == customer_id, Customer.owner_id == owner_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    tx_type = (tx_in.type or "").strip().upper()
    if tx_type not in {"GIVEN", "RECEIVED"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Transaction type must be 'GIVEN' or 'RECEIVED'.",
        )

    now = utcnow_naive()
    if tx_type == "GIVEN":
        customer.pending_amount = round((customer.pending_amount or 0.0) + tx_in.amount, 2)
    else:
        customer.pending_amount = max(0.0, round((customer.pending_amount or 0.0) - tx_in.amount, 2))
        customer.last_payment_date = now

    recalculate_customer_risk(customer, now=now)

    tx = KhataTransaction(
        customer_id=customer.id,
        type=tx_type,
        amount=tx_in.amount,
        balance_after=customer.pending_amount,
        note=tx_in.note,
        payment_mode=tx_in.payment_mode or "Cash",
        date=now,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return tx


@router.post("/customers/{customer_id}/reminder")
def generate_whatsapp_reminder(customer_id: int, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    customer = db.query(Customer).filter(Customer.id == customer_id, Customer.owner_id == owner_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    owner = db.query(User).filter(User.id == owner_id).first()
    store_name = owner.store_name if owner and owner.store_name else "Sharma General Store"
    upi_id = owner.upi_id if owner and owner.upi_id else "rajesh.sharma@okhdfcbank"

    if customer.risk_score >= 75:
        tone = "firm"
        message = (
            f"Namaste {customer.name} ji, {store_name} se nivedan hai ki aapka kul udhaar "
            f"₹{customer.pending_amount:,.2f} kaafi samay se baki hai. Kripya aaj shaam tak dukan par aakar "
            f"ya UPI ({upi_id}) dwara bhugtan karein taaki humari sewayen jari reh sakein. Dhanyawad!"
        )
    elif customer.risk_score >= 45:
        tone = "medium"
        message = (
            f"Namaste {customer.name} ji, {store_name} se gentle reminder: aapka baki hisab "
            f"₹{customer.pending_amount:,.2f} hai. Suvidhanusar agle 2 dino me clear kar dein. "
            f"UPI: {upi_id}. Dhanyawad!"
        )
    else:
        tone = "polite"
        message = (
            f"Namaste {customer.name} ji! Aasha hai aap kushal hain. {store_name} me aapka "
            f"halka sa balance ₹{customer.pending_amount:,.2f} baki hai. Agli baar dukan aate waqt jama kar dein. Shubhkamnayein!"
        )

    encoded_msg = urllib.parse.quote(message)
    digits = "".join(ch for ch in (customer.phone or "") if ch.isdigit())
    if len(digits) == 10:
        wa_phone = f"91{digits}"
    else:
        wa_phone = digits
    whatsapp_url = f"https://wa.me/{wa_phone}?text={encoded_msg}" if wa_phone else f"https://wa.me/?text={encoded_msg}"

    return {
        "customer_id": customer.id,
        "customer_name": customer.name,
        "phone": customer.phone,
        "pending_amount": customer.pending_amount,
        "tone": tone,
        "message": message,
        "whatsapp_url": whatsapp_url,
    }
