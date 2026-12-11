"""Portable JSON backup export and restore for the current store."""
from datetime import date, datetime
from typing import Any, Dict, List, Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth import clear_owner_store_data, get_active_owner_id
from app.database import get_db
from app.models import (
    Customer,
    Expense,
    KhataTransaction,
    Product,
    Purchase,
    PurchaseItem,
    Sale,
    SaleItem,
    SalePayment,
    Supplier,
    User,
)
from app.services.intelligence import recalculate_customer_risk, run_intelligence_engine, utcnow_naive

router = APIRouter(prefix="/api/v1/backup", tags=["Backup"])


class StoreBackupImportRequest(BaseModel):
    format: Literal["smartdukaan-backup-v1"]
    mode: Literal["merge", "replace"] = "merge"
    products: List[Dict[str, Any]] = Field(default_factory=list)
    customers: List[Dict[str, Any]] = Field(default_factory=list)
    khata_transactions: List[Dict[str, Any]] = Field(default_factory=list)
    suppliers: List[Dict[str, Any]] = Field(default_factory=list)
    purchases: List[Dict[str, Any]] = Field(default_factory=list)
    purchase_items: List[Dict[str, Any]] = Field(default_factory=list)
    expenses: List[Dict[str, Any]] = Field(default_factory=list)
    sales: List[Dict[str, Any]] = Field(default_factory=list)
    sale_items: List[Dict[str, Any]] = Field(default_factory=list)
    sale_payments: List[Dict[str, Any]] = Field(default_factory=list)


def serialize(row) -> Dict[str, Any]:
    return {
        column.name: (value.isoformat() if hasattr(value, "isoformat") else value)
        for column, value in ((c, getattr(row, c.name)) for c in row.__table__.columns)
    }


def _parse_datetime(value: Any, fallback: Optional[datetime] = None) -> Optional[datetime]:
    if not value:
        return fallback
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        return fallback


def _parse_date(value: Any, fallback: Optional[date] = None) -> Optional[date]:
    if not value:
        return fallback
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return fallback


@router.get("/export")
def export_store_backup(db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    owner = db.query(User).filter(User.id == owner_id).first()
    customers = db.query(Customer).filter(Customer.owner_id == owner_id).all()
    customer_ids = [c.id for c in customers]
    sales = db.query(Sale).filter(Sale.owner_id == owner_id).all()
    sale_ids = [s.id for s in sales]
    purchases = db.query(Purchase).filter(Purchase.owner_id == owner_id).all()
    purchase_ids = [p.id for p in purchases]

    khata_txs = (
        db.query(KhataTransaction).filter(KhataTransaction.customer_id.in_(customer_ids)).all()
        if customer_ids else []
    )
    sale_items = (
        db.query(SaleItem).filter(SaleItem.sale_id.in_(sale_ids)).all()
        if sale_ids else []
    )
    sale_payments = (
        db.query(SalePayment).filter(SalePayment.sale_id.in_(sale_ids)).all()
        if sale_ids else []
    )
    purchase_items = (
        db.query(PurchaseItem).filter(PurchaseItem.purchase_id.in_(purchase_ids)).all()
        if purchase_ids else []
    )

    return {
        "format": "smartdukaan-backup-v1",
        "exported_at": utcnow_naive().isoformat(),
        "owner": serialize(owner) if owner else None,
        "products": [serialize(row) for row in db.query(Product).filter(Product.owner_id == owner_id)],
        "customers": [serialize(row) for row in customers],
        "khata_transactions": [serialize(row) for row in khata_txs],
        "suppliers": [serialize(row) for row in db.query(Supplier).filter(Supplier.owner_id == owner_id)],
        "purchases": [serialize(row) for row in purchases],
        "purchase_items": [serialize(row) for row in purchase_items],
        "expenses": [serialize(row) for row in db.query(Expense).filter(Expense.owner_id == owner_id)],
        "sales": [serialize(row) for row in sales],
        "sale_items": [serialize(row) for row in sale_items],
        "sale_payments": [serialize(row) for row in sale_payments],
    }


def _is_int_id(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _restore_products(
    raw_products: List[Dict[str, Any]],
    db: Session,
    owner_id: int,
    now: datetime,
) -> tuple[Dict[int, int], int]:
    existing_by_barcode = {}
    existing_by_name = {}
    for prod in db.query(Product).filter(Product.owner_id == owner_id).all():
        if prod.barcode:
            existing_by_barcode[prod.barcode.strip()] = prod.id
        existing_by_name[prod.name.strip().lower()] = prod.id

    product_id_map: Dict[int, int] = {}
    created = 0
    for item in raw_products:
        name = str(item.get("name") or "").strip()
        if not name:
            continue
        barcode = str(item.get("barcode")).strip() if item.get("barcode") else None
        old_id = item.get("id")
        match_id = (existing_by_barcode.get(barcode) if barcode else None) or existing_by_name.get(name.lower())
        if match_id:
            if _is_int_id(old_id):
                product_id_map[old_id] = match_id
            continue

        prod = Product(
            owner_id=owner_id,
            name=name[:150],
            name_hindi=item.get("name_hindi"),
            category=str(item.get("category") or "Grocery")[:50],
            stock=max(0.0, float(item.get("stock") or 0.0)),
            unit=str(item.get("unit") or "pcs")[:20],
            cost_price=max(0.0, float(item.get("cost_price") or 0.0)),
            sell_price=max(0.0, float(item.get("sell_price") or 0.0)),
            min_stock=max(0.0, float(item.get("min_stock") if item.get("min_stock") is not None else 5.0)),
            expiry_date=_parse_date(item.get("expiry_date")),
            barcode=barcode[:50] if barcode else None,
            last_sold_date=_parse_datetime(item.get("last_sold_date")),
            created_at=_parse_datetime(item.get("created_at"), now),
            updated_at=_parse_datetime(item.get("updated_at"), now),
        )
        db.add(prod)
        db.flush()
        created += 1
        if _is_int_id(old_id):
            product_id_map[old_id] = prod.id
        if prod.barcode:
            existing_by_barcode[prod.barcode] = prod.id
        existing_by_name[prod.name.lower()] = prod.id
    return product_id_map, created


def _restore_customers_and_khata(
    raw_customers: List[Dict[str, Any]],
    raw_transactions: List[Dict[str, Any]],
    db: Session,
    owner_id: int,
    now: datetime,
) -> tuple[Dict[int, int], int, int]:
    existing_by_phone = {
        c.phone.strip(): c.id
        for c in db.query(Customer).filter(Customer.owner_id == owner_id).all()
        if c.phone
    }
    customer_id_map: Dict[int, int] = {}
    customers_created = 0
    for item in raw_customers:
        name = str(item.get("name") or "").strip()
        phone = str(item.get("phone") or "").strip()
        if not name or not phone:
            continue
        old_id = item.get("id")
        if phone in existing_by_phone:
            if _is_int_id(old_id):
                customer_id_map[old_id] = existing_by_phone[phone]
            continue

        cust = Customer(
            owner_id=owner_id,
            name=name[:100],
            phone=phone[:20],
            address=item.get("address"),
            pending_amount=max(0.0, float(item.get("pending_amount") or 0.0)),
            credit_limit=max(0.0, float(item.get("credit_limit") if item.get("credit_limit") is not None else 5000.0)),
            last_payment_date=_parse_datetime(item.get("last_payment_date")),
            created_at=_parse_datetime(item.get("created_at"), now),
        )
        recalculate_customer_risk(cust, now=now)
        db.add(cust)
        db.flush()
        customers_created += 1
        if _is_int_id(old_id):
            customer_id_map[old_id] = cust.id
        existing_by_phone[cust.phone] = cust.id

    khata_created = 0
    for tx in raw_transactions:
        new_cust_id = customer_id_map.get(tx.get("customer_id"))
        tx_type = str(tx.get("type") or "").upper()
        amount = float(tx.get("amount") or 0.0)
        if not new_cust_id or tx_type not in {"GIVEN", "RECEIVED"} or amount <= 0:
            continue
        db.add(KhataTransaction(
            customer_id=new_cust_id,
            type=tx_type,
            amount=amount,
            balance_after=max(0.0, float(tx.get("balance_after") or 0.0)),
            note=tx.get("note"),
            payment_mode=str(tx.get("payment_mode") or "Cash")[:30],
            date=_parse_datetime(tx.get("date"), now),
        ))
        khata_created += 1
    return customer_id_map, customers_created, khata_created


def _restore_suppliers_and_purchases(
    payload: StoreBackupImportRequest,
    product_id_map: Dict[int, int],
    db: Session,
    owner_id: int,
    now: datetime,
) -> tuple[int, int]:
    existing_suppliers = {
        s.name.strip().lower(): s.id
        for s in db.query(Supplier).filter(Supplier.owner_id == owner_id).all()
    }
    supplier_id_map: Dict[int, int] = {}
    suppliers_created = 0
    for sup in payload.suppliers:
        name = str(sup.get("name") or "").strip()
        if not name:
            continue
        old_id = sup.get("id")
        if name.lower() in existing_suppliers:
            if _is_int_id(old_id):
                supplier_id_map[old_id] = existing_suppliers[name.lower()]
            continue
        row = Supplier(
            owner_id=owner_id,
            name=name[:150],
            phone=sup.get("phone"),
            gstin=sup.get("gstin"),
            address=sup.get("address"),
            pending_amount=max(0.0, float(sup.get("pending_amount") or 0.0)),
            created_at=_parse_datetime(sup.get("created_at"), now),
        )
        db.add(row)
        db.flush()
        suppliers_created += 1
        if _is_int_id(old_id):
            supplier_id_map[old_id] = row.id
        existing_suppliers[name.lower()] = row.id

    purchase_id_map: Dict[int, int] = {}
    purchases_created = 0
    for p in payload.purchases:
        new_sup_id = supplier_id_map.get(p.get("supplier_id"))
        if not new_sup_id:
            continue
        row = Purchase(
            owner_id=owner_id,
            supplier_id=new_sup_id,
            bill_number=p.get("bill_number"),
            total_amount=max(0.0, float(p.get("total_amount") or 0.0)),
            paid_amount=max(0.0, float(p.get("paid_amount") or 0.0)),
            due_amount=max(0.0, float(p.get("due_amount") or 0.0)),
            payment_mode=str(p.get("payment_mode") or "Cash")[:30],
            created_at=_parse_datetime(p.get("created_at"), now),
        )
        db.add(row)
        db.flush()
        purchases_created += 1
        if _is_int_id(p.get("id")):
            purchase_id_map[p["id"]] = row.id

    for p_item in payload.purchase_items:
        new_purchase_id = purchase_id_map.get(p_item.get("purchase_id"))
        new_product_id = product_id_map.get(p_item.get("product_id"))
        if not new_purchase_id or not new_product_id:
            continue
        db.add(PurchaseItem(
            purchase_id=new_purchase_id,
            product_id=new_product_id,
            quantity=max(0.0, float(p_item.get("quantity") or 0.0)),
            cost_price=max(0.0, float(p_item.get("cost_price") or 0.0)),
            subtotal=max(0.0, float(p_item.get("subtotal") or 0.0)),
        ))
    return suppliers_created, purchases_created


def _restore_sales_and_expenses(
    payload: StoreBackupImportRequest,
    product_id_map: Dict[int, int],
    customer_id_map: Dict[int, int],
    db: Session,
    owner_id: int,
    now: datetime,
) -> tuple[int, int]:
    expenses_created = 0
    for exp in payload.expenses:
        amount = float(exp.get("amount") or 0.0)
        category = str(exp.get("category") or "").strip()
        if not category or amount <= 0:
            continue
        db.add(Expense(
            owner_id=owner_id,
            category=category[:80],
            amount=amount,
            payment_mode=str(exp.get("payment_mode") or "Cash")[:30],
            note=exp.get("note"),
            expense_date=_parse_date(exp.get("expense_date"), date.today()),
            created_at=_parse_datetime(exp.get("created_at"), now),
        ))
        expenses_created += 1

    owner_invoices = {row[0] for row in db.query(Sale.invoice_no).filter(Sale.owner_id == owner_id).all()}
    all_invoices = {row[0] for row in db.query(Sale.invoice_no).all()}
    sale_id_map: Dict[int, int] = {}
    sales_created = 0
    for s in payload.sales:
        inv = str(s.get("invoice_no") or "").strip() or f"RESTORE-{uuid4().hex[:10].upper()}"
        if inv in owner_invoices and payload.mode == "merge":
            continue
        while inv in all_invoices:
            inv = f"{inv[:38]}-{uuid4().hex[:6].upper()}"
        all_invoices.add(inv)
        owner_invoices.add(inv)
        row = Sale(
            owner_id=owner_id,
            invoice_no=inv[:50],
            customer_id=customer_id_map.get(s.get("customer_id")),
            customer_name=s.get("customer_name") or "Walk-in Customer",
            total_amount=max(0.0, float(s.get("total_amount") or 0.0)),
            subtotal_amount=max(0.0, float(s.get("subtotal_amount") or 0.0)),
            discount_amount=max(0.0, float(s.get("discount_amount") or 0.0)),
            round_off_amount=float(s.get("round_off_amount") or 0.0),
            payment_mode=str(s.get("payment_mode") or "Cash")[:30],
            items_count=max(0, int(s.get("items_count") or 0)),
            notes=s.get("notes"),
            is_returned=bool(s.get("is_returned", False)),
            returned_at=_parse_datetime(s.get("returned_at")),
            created_at=_parse_datetime(s.get("created_at"), now),
        )
        db.add(row)
        db.flush()
        sales_created += 1
        if _is_int_id(s.get("id")):
            sale_id_map[s["id"]] = row.id

    for s_item in payload.sale_items:
        new_sale_id = sale_id_map.get(s_item.get("sale_id"))
        if not new_sale_id:
            continue
        db.add(SaleItem(
            sale_id=new_sale_id,
            product_id=product_id_map.get(s_item.get("product_id")),
            product_name=str(s_item.get("product_name") or "Item")[:150],
            quantity=max(0.0, float(s_item.get("quantity") or 0.0)),
            unit=str(s_item.get("unit") or "pcs")[:20],
            unit_price=max(0.0, float(s_item.get("unit_price") or 0.0)),
            subtotal=max(0.0, float(s_item.get("subtotal") or 0.0)),
        ))

    for s_pay in payload.sale_payments:
        new_sale_id = sale_id_map.get(s_pay.get("sale_id"))
        if not new_sale_id:
            continue
        db.add(SalePayment(
            sale_id=new_sale_id,
            mode=str(s_pay.get("mode") or "Cash")[:30],
            amount=max(0.0, float(s_pay.get("amount") or 0.0)),
            created_at=_parse_datetime(s_pay.get("created_at"), now),
        ))
    return expenses_created, sales_created


@router.post("/import")
def import_store_backup(
    payload: StoreBackupImportRequest,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """Restore a store backup JSON scoped strictly to the active owner."""
    now = utcnow_naive()
    try:
        if payload.mode == "replace":
            clear_owner_store_data(owner_id, db)

        product_id_map, products_created = _restore_products(payload.products, db, owner_id, now)
        customer_id_map, customers_created, khata_created = _restore_customers_and_khata(
            payload.customers, payload.khata_transactions, db, owner_id, now
        )
        suppliers_created, purchases_created = _restore_suppliers_and_purchases(
            payload, product_id_map, db, owner_id, now
        )
        expenses_created, sales_created = _restore_sales_and_expenses(
            payload, product_id_map, customer_id_map, db, owner_id, now
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Could not import backup: {exc}") from exc

    if payload.mode == "replace":
        run_intelligence_engine(db, owner_id=owner_id)

    return {
        "status": "success",
        "mode": payload.mode,
        "restored": {
            "products": products_created,
            "customers": customers_created,
            "khata_transactions": khata_created,
            "suppliers": suppliers_created,
            "purchases": purchases_created,
            "expenses": expenses_created,
            "sales": sales_created,
        },
    }
