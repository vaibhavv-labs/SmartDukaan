"""
KiranaMind AI — Sales & Billing API Routes
Handles bill generation, stock auto-deduction, and auto-Khata debit for udhaar purchases.
"""

from typing import List, Optional
import random
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.database import get_db
from app.models import Sale, SaleItem, Product, Customer, KhataTransaction
from app.schemas import SaleCreate, SaleResponse
from app.services.intelligence import recalculate_customer_risk, utcnow_naive
from app.auth import get_active_owner_id

router = APIRouter(prefix="/api/v1/sales", tags=["Sales"])

PAYMENT_MODE_MAP = {
    "cash": "Cash",
    "nagad": "Cash",
    "upi": "UPI",
    "online": "UPI",
    "udhaar": "Udhaar",
    "udhar": "Udhaar",
    "credit": "Udhaar",
}


def normalize_payment_mode(raw_mode: Optional[str]) -> str:
    key = (raw_mode or "Cash").strip().lower()
    if key not in PAYMENT_MODE_MAP:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported payment mode '{raw_mode}'. Use Cash, UPI, or Udhaar.",
        )
    return PAYMENT_MODE_MAP[key]


@router.get("/", response_model=List[SaleResponse])
def get_sales(
    payment_mode: Optional[str] = Query(None, description="Cash, UPI, Udhaar"),
    limit: int = 50,
    skip: int = 0,
    db: Session = Depends(get_db),
    owner_id: Optional[int] = Depends(get_active_owner_id),
):
    query = db.query(Sale)
    if owner_id is not None:
        query = query.filter(Sale.owner_id == owner_id)
    query = query.order_by(Sale.created_at.desc())
    if payment_mode and payment_mode.lower() != "all":
        normalized = normalize_payment_mode(payment_mode)
        query = query.filter(func.lower(Sale.payment_mode) == normalized.lower())
    return query.offset(skip).limit(limit).all()


@router.get("/{sale_id}", response_model=SaleResponse)
def get_sale(
    sale_id: int,
    db: Session = Depends(get_db),
    owner_id: Optional[int] = Depends(get_active_owner_id),
):
    q = db.query(Sale).filter(Sale.id == sale_id)
    if owner_id is not None:
        q = q.filter(Sale.owner_id == owner_id)
    sale = q.first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale invoice not found")
    return sale


@router.post("/", response_model=SaleResponse, status_code=status.HTTP_201_CREATED)
def create_sale(
    sale_in: SaleCreate,
    db: Session = Depends(get_db),
    owner_id: Optional[int] = Depends(get_active_owner_id),
):
    now = utcnow_naive()
    payment_mode = normalize_payment_mode(sale_in.payment_mode)

    # 1. Generate unique invoice number
    for _ in range(5):
        rand_suffix = random.randint(1000, 9999)
        invoice_no = f"INV-{now.strftime('%Y%m%d')}-{rand_suffix}"
        if not db.query(Sale).filter(Sale.invoice_no == invoice_no).first():
            break

    # 2. Resolve customer by ID or name
    customer = None
    raw_name = (sale_in.customer_name or "").strip()
    customer_name = raw_name or "Walk-in Customer"

    if sale_in.customer_id:
        cq = db.query(Customer).filter(Customer.id == sale_in.customer_id)
        if owner_id is not None:
            cq = cq.filter(Customer.owner_id == owner_id)
        customer = cq.first()
        if customer:
            customer_name = customer.name
    elif raw_name and raw_name.lower() != "walk-in customer":
        cq = db.query(Customer)
        if owner_id is not None:
            cq = cq.filter(Customer.owner_id == owner_id)
        customer = cq.filter(Customer.name.ilike(raw_name)).first()
        if not customer:
            customer = cq.filter(Customer.name.ilike(f"{raw_name}%")).first()
        if customer:
            customer_name = customer.name

    # If Udhaar sale, ensure a customer ledger exists
    if payment_mode == "Udhaar" and not customer:
        if customer_name.lower() == "walk-in customer":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Customer is required for Udhaar (credit) bills.",
            )
        customer = Customer(
            owner_id=owner_id,
            name=customer_name,
            phone="Not provided",
            pending_amount=0.0,
            credit_limit=5000.0,
            created_at=now,
        )
        db.add(customer)
        db.flush()

    computed_total = round(sum(item.subtotal for item in sale_in.items), 2)
    final_total = round(sale_in.total_amount if sale_in.total_amount > 0 else computed_total, 2)

    # 3. Create Sale Record
    sale = Sale(
        owner_id=owner_id,
        invoice_no=invoice_no,
        customer_id=customer.id if customer else None,
        customer_name=customer_name,
        total_amount=final_total,
        payment_mode=payment_mode,
        items_count=len(sale_in.items),
        notes=sale_in.notes,
        created_at=now,
    )
    db.add(sale)
    db.flush()

    # 4. Process line items & auto-deduct stock
    for item_data in sale_in.items:
        product = None
        pq = db.query(Product)
        if owner_id is not None:
            pq = pq.filter(Product.owner_id == owner_id)
        if item_data.product_id:
            product = pq.filter(Product.id == item_data.product_id).first()
        elif item_data.product_name:
            product = pq.filter(Product.name.ilike(item_data.product_name.strip())).first()

        sale_item = SaleItem(
            sale_id=sale.id,
            product_id=product.id if product else item_data.product_id,
            product_name=item_data.product_name,
            quantity=item_data.quantity,
            unit=item_data.unit,
            unit_price=item_data.unit_price,
            subtotal=item_data.subtotal,
        )
        db.add(sale_item)

        if product:
            product.stock = max(0.0, round(product.stock - item_data.quantity, 2))
            product.last_sold_date = now
            product.updated_at = now

    # 5. If Udhaar (Credit) sale, automatically update Khata ledger
    if payment_mode == "Udhaar" and customer:
        customer.pending_amount = round((customer.pending_amount or 0.0) + final_total, 2)
        recalculate_customer_risk(customer, now=now)

        transaction = KhataTransaction(
            customer_id=customer.id,
            type="GIVEN",
            amount=final_total,
            balance_after=customer.pending_amount,
            note=f"Voice/POS Bill #{invoice_no}",
            payment_mode="Udhaar",
            date=now,
        )
        db.add(transaction)

    db.commit()
    db.refresh(sale)
    return sale
