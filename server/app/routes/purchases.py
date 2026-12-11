"""Supplier and purchase-inward endpoints."""

from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.auth import get_active_owner_id
from app.database import get_db
from app.models import Supplier, Purchase, PurchaseItem, Product
from app.schemas import SupplierCreate, SupplierPaymentCreate, SupplierResponse, PurchaseCreate, PurchaseResponse
from app.services.intelligence import utcnow_naive

router = APIRouter(prefix="/api/v1/purchases", tags=["Suppliers & Purchases"])


@router.get("/suppliers", response_model=List[SupplierResponse])
def list_suppliers(db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    return db.query(Supplier).filter(Supplier.owner_id == owner_id).order_by(Supplier.name).all()


@router.post("/suppliers", response_model=SupplierResponse, status_code=status.HTTP_201_CREATED)
def create_supplier(payload: SupplierCreate, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    name = payload.name.strip()
    if db.query(Supplier).filter(Supplier.owner_id == owner_id, Supplier.name.ilike(name)).first():
        raise HTTPException(status_code=409, detail="Supplier already exists")
    supplier = Supplier(owner_id=owner_id, **payload.model_dump(exclude={"name"}), name=name)
    db.add(supplier)
    db.commit()
    db.refresh(supplier)
    return supplier


@router.post("/suppliers/{supplier_id}/pay", response_model=SupplierResponse)
def pay_supplier_due(
    supplier_id: int,
    payload: SupplierPaymentCreate,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """Record a payment against a supplier's pending due balance."""
    supplier = db.query(Supplier).filter(Supplier.id == supplier_id, Supplier.owner_id == owner_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")
    pending = round(float(supplier.pending_amount or 0.0), 2)
    amount = round(float(payload.amount), 2)
    if pending <= 0:
        raise HTTPException(status_code=400, detail="No pending balance due for this supplier.")
    if amount > pending:
        raise HTTPException(status_code=400, detail="Payment cannot exceed supplier pending balance.")
    supplier.pending_amount = max(0.0, round(pending - amount, 2))
    db.commit()
    db.refresh(supplier)
    return supplier


@router.get("/", response_model=List[PurchaseResponse])
def list_purchases(db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    return db.query(Purchase).filter(Purchase.owner_id == owner_id).order_by(Purchase.created_at.desc()).limit(100).all()


@router.post("/", response_model=PurchaseResponse, status_code=status.HTTP_201_CREATED)
def create_purchase(payload: PurchaseCreate, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    supplier = db.query(Supplier).filter(Supplier.id == payload.supplier_id, Supplier.owner_id == owner_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")
    products = {}
    for item in payload.items:
        product = db.query(Product).filter(Product.id == item.product_id, Product.owner_id == owner_id).first()
        if not product:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found")
        products[item.product_id] = product
    total = round(sum(item.quantity * item.cost_price for item in payload.items), 2)
    if payload.paid_amount > total:
        raise HTTPException(status_code=400, detail="Paid amount cannot exceed purchase total")
    due = round(total - payload.paid_amount, 2)
    purchase = Purchase(owner_id=owner_id, supplier_id=supplier.id, bill_number=(payload.bill_number or "").strip() or None, total_amount=total, paid_amount=payload.paid_amount, due_amount=due, payment_mode=payload.payment_mode, created_at=utcnow_naive())
    db.add(purchase)
    db.flush()
    for item in payload.items:
        product = products[item.product_id]
        subtotal = round(item.quantity * item.cost_price, 2)
        db.add(PurchaseItem(purchase_id=purchase.id, product_id=product.id, quantity=item.quantity, cost_price=item.cost_price, subtotal=subtotal))
        product.stock = round(product.stock + item.quantity, 2)
        product.cost_price = item.cost_price
        product.updated_at = utcnow_naive()
    supplier.pending_amount = round(supplier.pending_amount + due, 2)
    db.commit()
    db.refresh(purchase)
    return purchase
