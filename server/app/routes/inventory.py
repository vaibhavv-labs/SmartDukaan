"""
KiranaMind AI — Inventory Management Routes
"""

from typing import List, Optional
from datetime import date, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import or_
from app.database import get_db
from app.models import Product, SaleItem
from app.schemas import ProductCreate, ProductUpdate, ProductResponse
from app.services.intelligence import utcnow_naive
from app.auth import get_active_owner_id

router = APIRouter(prefix="/api/v1/inventory", tags=["Inventory"])

SORT_COLUMN_MAP = {
    "name": Product.name,
    "category": Product.category,
    "stock": Product.stock,
    "sell_price": Product.sell_price,
    "price": Product.sell_price,
    "cost_price": Product.cost_price,
    "expiry_date": Product.expiry_date,
    "expiry": Product.expiry_date,
    "created_at": Product.created_at,
}


@router.get("/", response_model=List[ProductResponse])
def get_products(
    search: Optional[str] = Query(None, description="Search by name, category, or barcode"),
    category: Optional[str] = Query(None, description="Filter by category"),
    stock_status: Optional[str] = Query(None, description="all, low, out, expiring"),
    sort_by: Optional[str] = Query("name", description="name, stock, sell_price, price, expiry_date, expiry"),
    sort_dir: Optional[str] = Query("asc", description="asc, desc"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    query = db.query(Product).filter(Product.owner_id == owner_id)

    if search:
        search_fmt = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Product.name.ilike(search_fmt),
                Product.category.ilike(search_fmt),
                Product.barcode.ilike(search_fmt),
            )
        )

    if category and category != "All":
        query = query.filter(Product.category == category)

    if stock_status == "low":
        query = query.filter(Product.stock > 0, Product.stock <= Product.min_stock)
    elif stock_status == "out":
        query = query.filter(Product.stock <= 0)
    elif stock_status == "expiring":
        threshold = date.today() + timedelta(days=15)
        query = query.filter(
            Product.stock > 0,
            Product.expiry_date != None,
            Product.expiry_date <= threshold,
        )

    sort_key = (sort_by or "name").lower()
    sort_col = SORT_COLUMN_MAP.get(sort_key, Product.name)
    if sort_dir and sort_dir.lower() == "desc":
        query = query.order_by(sort_col.desc())
    else:
        query = query.order_by(sort_col.asc())

    return query.offset(skip).limit(limit).all()


@router.get("/summary/stats")
def get_inventory_stats(db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    products = db.query(Product).filter(Product.owner_id == owner_id).all()
    total_products = len(products)
    total_value = sum(p.stock * p.cost_price for p in products)
    low_stock = sum(1 for p in products if 0 < p.stock <= p.min_stock)
    out_of_stock = sum(1 for p in products if p.stock <= 0)
    today = date.today()
    expiring = sum(
        1
        for p in products
        if p.stock > 0 and p.expiry_date and (p.expiry_date - today).days <= 15
    )

    return {
        "total_products": total_products,
        "total_inventory_value": round(total_value, 2),
        "low_stock_count": low_stock,
        "out_of_stock_count": out_of_stock,
        "expiring_soon_count": expiring,
    }


@router.get("/{product_id}", response_model=ProductResponse)
def get_product(product_id: int, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    product = db.query(Product).filter(Product.id == product_id, Product.owner_id == owner_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


@router.post("/", response_model=ProductResponse, status_code=status.HTTP_201_CREATED)
def create_product(product_in: ProductCreate, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    barcode = product_in.barcode.strip() if product_in.barcode else None
    if barcode and db.query(Product).filter(Product.barcode == barcode, Product.owner_id == owner_id).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A product with this barcode already exists")
    now = utcnow_naive()
    product_data = product_in.model_dump()
    product_data["barcode"] = barcode
    product = Product(
        **product_data,
        owner_id=owner_id,
        created_at=now,
        updated_at=now,
    )
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


@router.put("/{product_id}", response_model=ProductResponse)
def update_product(
    product_id: int,
    product_in: ProductUpdate,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    product = db.query(Product).filter(Product.id == product_id, Product.owner_id == owner_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    requested_barcode = product_in.barcode.strip() if product_in.barcode else None
    if requested_barcode:
        duplicate = db.query(Product).filter(
            Product.barcode == requested_barcode,
            Product.owner_id == owner_id,
            Product.id != product_id,
        ).first()
        if duplicate:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A product with this barcode already exists")

    for field, val in product_in.model_dump(exclude_unset=True).items():
        if field == "barcode" and val:
            val = requested_barcode
        setattr(product, field, val)
    product.updated_at = utcnow_naive()

    db.commit()
    db.refresh(product)
    return product


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_product(product_id: int, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    product = db.query(Product).filter(Product.id == product_id, Product.owner_id == owner_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    if db.query(SaleItem).filter(SaleItem.product_id == product_id).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This product has sale history and cannot be deleted. Set its stock to zero instead.",
        )

    db.delete(product)
    db.commit()
    return None
