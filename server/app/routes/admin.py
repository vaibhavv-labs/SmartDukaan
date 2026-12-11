"""
KiranaMind AI — Platform Admin Routes
Exposes registered shop owners, their profile details, and aggregated total sales & debt.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.database import get_db
from app.models import User, Sale, Customer, Product
from app.schemas import (
    AdminOverviewStats,
    AdminShopOwnerSummary,
    AdminShopOwnersResponse,
    AdminResetPasswordRequest,
)
from app.auth import require_admin, get_password_hash, delete_owner_and_data

router = APIRouter(prefix="/api/v1/admin", tags=["Admin"])


@router.get("/shop-owners", response_model=AdminShopOwnersResponse)
def list_shop_owners(
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    owners = (
        db.query(User)
        .filter(User.role == "owner")
        .order_by(User.created_at.desc(), User.id.desc())
        .all()
    )

    sales_rows = (
        db.query(
            Sale.owner_id,
            func.coalesce(func.sum(Sale.total_amount), 0.0),
            func.count(Sale.id),
        )
        .filter(Sale.is_returned == False)
        .group_by(Sale.owner_id)
        .all()
    )
    sales_by_owner = {
        row[0]: (round(float(row[1] or 0.0), 2), int(row[2] or 0))
        for row in sales_rows
    }

    debt_rows = (
        db.query(
            Customer.owner_id,
            func.coalesce(func.sum(Customer.pending_amount), 0.0),
            func.count(Customer.id),
        )
        .group_by(Customer.owner_id)
        .all()
    )
    debt_by_owner = {
        row[0]: (round(float(row[1] or 0.0), 2), int(row[2] or 0))
        for row in debt_rows
    }

    product_rows = (
        db.query(Product.owner_id, func.count(Product.id))
        .group_by(Product.owner_id)
        .all()
    )
    products_by_owner = {row[0]: int(row[1] or 0) for row in product_rows}

    owner_summaries = []
    platform_sales = 0.0
    platform_debt = 0.0
    platform_orders = 0

    for owner in owners:
        owner_sales, owner_orders = sales_by_owner.get(owner.id, (0.0, 0))
        owner_debt, owner_customers = debt_by_owner.get(owner.id, (0.0, 0))
        owner_products = products_by_owner.get(owner.id, 0)

        platform_sales += owner_sales
        platform_debt += owner_debt
        platform_orders += owner_orders

        owner_summaries.append(
            AdminShopOwnerSummary(
                id=owner.id,
                username=owner.username,
                email=owner.email,
                full_name=owner.full_name,
                store_name=owner.store_name,
                phone=owner.phone,
                address=owner.address,
                upi_id=owner.upi_id,
                gstin=owner.gstin or "",
                created_at=owner.created_at,
                total_sales=owner_sales,
                total_orders=owner_orders,
                total_debt=owner_debt,
                customers_count=owner_customers,
                products_count=owner_products,
            )
        )

    return AdminShopOwnersResponse(
        summary=AdminOverviewStats(
            total_owners=len(owner_summaries),
            total_sales=round(platform_sales, 2),
            total_debt=round(platform_debt, 2),
            total_orders=platform_orders,
        ),
        shop_owners=owner_summaries,
    )


@router.post("/shop-owners/{owner_id}/reset-password")
def admin_reset_owner_password(
    owner_id: int,
    payload: AdminResetPasswordRequest,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    owner = db.query(User).filter(User.id == owner_id, User.role == "owner").first()
    if not owner:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shop owner not found.")

    owner.hashed_password = get_password_hash(payload.new_password)
    db.commit()
    return {
        "status": "success",
        "message": f"Password updated for {owner.store_name or owner.username}.",
    }


@router.delete("/shop-owners/{owner_id}")
def admin_remove_shop_owner(
    owner_id: int,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    owner = db.query(User).filter(User.id == owner_id, User.role == "owner").first()
    if not owner:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shop owner not found.")

    store_name = owner.store_name or owner.username
    delete_owner_and_data(owner.id, db)
    return {
        "status": "deleted",
        "owner_id": owner_id,
        "store_name": store_name,
        "message": f"Shop '{store_name}' and all its records have been removed.",
    }
