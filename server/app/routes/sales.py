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
from app.models import Sale, SaleItem, SalePayment, Product, Customer, KhataTransaction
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
    limit: int = Query(50, ge=1, le=200),
    skip: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    query = db.query(Sale).filter(Sale.owner_id == owner_id).order_by(Sale.created_at.desc())
    if payment_mode and payment_mode.lower() != "all":
        normalized = normalize_payment_mode(payment_mode)
        query = query.filter(func.lower(Sale.payment_mode) == normalized.lower())
    return query.offset(skip).limit(limit).all()


@router.get("/{sale_id}", response_model=SaleResponse)
def get_sale(sale_id: int, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    sale = db.query(Sale).filter(Sale.id == sale_id, Sale.owner_id == owner_id).first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale invoice not found")
    return sale


@router.post("/{sale_id}/return", response_model=SaleResponse)
def return_sale(sale_id: int, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    """Demo full-invoice return: restores stock and reverses the credit portion."""
    sale = db.query(Sale).filter(Sale.id == sale_id, Sale.owner_id == owner_id).first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale invoice not found")
    if sale.is_returned:
        raise HTTPException(status_code=409, detail="This invoice has already been returned")
    for item in sale.items:
        if item.product_id:
            product = db.query(Product).filter(Product.id == item.product_id, Product.owner_id == owner_id).first()
            if product:
                product.stock = round(product.stock + item.quantity, 2)
                product.updated_at = utcnow_naive()
    credit_amount = round(sum(payment.amount for payment in sale.payments if payment.mode == "Udhaar"), 2)
    if credit_amount and sale.customer_id:
        customer = db.query(Customer).filter(Customer.id == sale.customer_id, Customer.owner_id == owner_id).first()
        if customer:
            customer.pending_amount = max(0, round(customer.pending_amount - credit_amount, 2))
            recalculate_customer_risk(customer)
            db.add(KhataTransaction(customer_id=customer.id, type="RECEIVED", amount=credit_amount, balance_after=customer.pending_amount, note=f"Return of invoice #{sale.invoice_no}", payment_mode="Return", date=utcnow_naive()))
    sale.is_returned = True
    sale.returned_at = utcnow_naive()
    db.commit()
    db.refresh(sale)
    return sale


@router.post("/", response_model=SaleResponse, status_code=status.HTTP_201_CREATED)
def create_sale(sale_in: SaleCreate, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    now = utcnow_naive()
    payment_mode = normalize_payment_mode(sale_in.payment_mode)
    normalized_payments = []
    for payment in sale_in.payments:
        normalized_payments.append((normalize_payment_mode(payment.mode), round(payment.amount, 2)))

    # 1. Generate unique invoice number
    for _ in range(5):
        rand_suffix = random.randint(1000, 9999)
        invoice_no = f"INV-{now.strftime('%Y%m%d')}-{rand_suffix}"
        if not db.query(Sale).filter(Sale.invoice_no == invoice_no).first():
            break
    else:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not allocate an invoice number. Please retry.",
        )

    # 2. Resolve customer by ID or name
    customer = None
    raw_name = (sale_in.customer_name or "").strip()
    customer_name = raw_name or "Walk-in Customer"

    if sale_in.customer_id:
        customer = db.query(Customer).filter(Customer.id == sale_in.customer_id, Customer.owner_id == owner_id).first()
        if not customer:
            raise HTTPException(status_code=404, detail=f"Customer {sale_in.customer_id} not found")
        customer_name = customer.name
    elif raw_name and raw_name.lower() != "walk-in customer":
        customer = db.query(Customer).filter(Customer.name.ilike(raw_name), Customer.owner_id == owner_id).first()
        if customer:
            customer_name = customer.name

    has_credit_payment = payment_mode == "Udhaar" or any(mode == "Udhaar" for mode, _amount in normalized_payments)
    # If any balance is on Udhaar, ensure a customer ledger exists.
    if has_credit_payment and not customer:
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

    subtotal_amount = round(sum(item.subtotal for item in sale_in.items), 2)
    expected_total = round(subtotal_amount - sale_in.discount_amount + sale_in.round_off_amount, 2)
    if expected_total < 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Discount cannot exceed bill subtotal.")
    if abs(sale_in.total_amount - expected_total) > 0.01:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Sale total must equal subtotal minus discount plus round-off.",
        )
    final_total = expected_total
    if normalized_payments:
        split_total = round(sum(amount for _mode, amount in normalized_payments), 2)
        if abs(split_total - final_total) > 0.01:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Split payment amounts must equal the final bill total.")
    else:
        normalized_payments = [(payment_mode, final_total)]
    credit_amount = round(sum(amount for mode, amount in normalized_payments if mode == "Udhaar"), 2)

    # Resolve products and validate all stock before making any persistent change.
    # This prevents a partially-created sale or negative inventory when the same
    # product appears on more than one bill line.
    resolved_items = []
    requested_quantities = {}
    for item_data in sale_in.items:
        product = None
        if item_data.product_id:
            product = db.query(Product).filter(Product.id == item_data.product_id, Product.owner_id == owner_id).first()
            if not product:
                raise HTTPException(status_code=404, detail=f"Product {item_data.product_id} not found")
        elif item_data.product_name:
            product = db.query(Product).filter(Product.name.ilike(item_data.product_name.strip()), Product.owner_id == owner_id).first()

        if product:
            requested_quantities[product.id] = requested_quantities.get(product.id, 0.0) + item_data.quantity
        resolved_items.append((item_data, product))

    for item_data, product in resolved_items:
        if product and requested_quantities[product.id] > product.stock:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Insufficient stock for '{product.name}'. Available: {product.stock:g} {product.unit}.",
            )
        if product:
            expected_subtotal = round(item_data.quantity * product.sell_price, 2)
            if abs(item_data.unit_price - product.sell_price) > 0.01 or abs(item_data.subtotal - expected_subtotal) > 0.01:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Price mismatch for '{product.name}'. Refresh the cart and try again.",
                )

    if credit_amount > 0 and customer and customer.pending_amount + credit_amount > customer.credit_limit:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Credit limit exceeded for {customer.name}.",
        )

    # 3. Create Sale Record
    sale = Sale(
        owner_id=owner_id,
        invoice_no=invoice_no,
        customer_id=customer.id if customer else None,
        customer_name=customer_name,
        total_amount=final_total,
        subtotal_amount=subtotal_amount,
        discount_amount=sale_in.discount_amount,
        round_off_amount=sale_in.round_off_amount,
        payment_mode=payment_mode,
        items_count=len(sale_in.items),
        notes=sale_in.notes,
        created_at=now,
    )
    db.add(sale)
    db.flush()

    for mode, amount in normalized_payments:
        db.add(SalePayment(sale_id=sale.id, mode=mode, amount=amount, created_at=now))

    # 4. Process line items & auto-deduct stock
    for item_data, product in resolved_items:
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
            product.stock = round(product.stock - item_data.quantity, 2)
            product.last_sold_date = now
            product.updated_at = now

    # 5. Add only the Udhaar share of a split payment to the Khata ledger.
    if credit_amount > 0 and customer:
        customer.pending_amount = round((customer.pending_amount or 0.0) + credit_amount, 2)
        recalculate_customer_risk(customer, now=now)

        transaction = KhataTransaction(
            customer_id=customer.id,
            type="GIVEN",
            amount=credit_amount,
            balance_after=customer.pending_amount,
            note=f"Voice/POS Bill #{invoice_no}",
            payment_mode="Udhaar",
            date=now,
        )
        db.add(transaction)

    db.commit()
    db.refresh(sale)
    return sale
