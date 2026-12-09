"""
KiranaMind AI — Auth & Profile Routes
"""

from collections import defaultdict
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import User, Product, Customer, Sale, SaleItem, Insight
from app.schemas import (
    UserCreate,
    UserUpdate,
    UserResponse,
    LoginRequest,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    Token,
)
from app.auth import (
    verify_password,
    get_password_hash,
    create_access_token,
    get_current_user,
    get_authenticated_user,
    delete_owner_and_data,
)
from app.services.intelligence import utcnow_naive

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])


@router.post("/register", response_model=Token)
def register(user_data: UserCreate, db: Session = Depends(get_db)):
    existing = db.query(User).filter(
        (User.username == user_data.username) | (User.email == user_data.email)
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username or email already registered",
        )

    new_user = User(
        username=user_data.username,
        email=user_data.email,
        hashed_password=get_password_hash(user_data.password),
        full_name=user_data.full_name,
        store_name=user_data.store_name,
        phone=user_data.phone,
        address=user_data.address,
        upi_id=user_data.upi_id,
        gstin=user_data.gstin,
        role="owner",
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    token = create_access_token({"sub": new_user.username})
    return Token(access_token=token, user=new_user)


@router.post("/login", response_model=Token)
def login(login_data: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == login_data.username.strip()).first()
    if not user or not verify_password(login_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
        )

    if login_data.role and user.role != login_data.role:
        expected_label = "Admin" if login_data.role == "admin" else "Shop Owner"
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is not registered as {expected_label}. Please switch login mode.",
        )

    token = create_access_token({"sub": user.username, "role": user.role})
    return Token(access_token=token, user=user)


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    if not current_user:
        raise HTTPException(status_code=404, detail="User not found")
    return current_user


@router.put("/profile", response_model=UserResponse)
def update_profile(
    updates: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user:
        raise HTTPException(status_code=404, detail="User not found")

    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(current_user, field, value)

    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """Resets password after verifying username and registered email address."""
    username = payload.username.strip()
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.username == username).first()
    if not user or (user.email or "").strip().lower() != email:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found matching that username and registered email.",
        )

    if payload.role and user.role != payload.role:
        expected_label = "Admin" if payload.role == "admin" else "Shop Owner"
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is not registered as {expected_label}.",
        )

    user.hashed_password = get_password_hash(payload.new_password)
    db.commit()
    return {"status": "success", "message": "Password reset successfully. You can now log in."}


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_authenticated_user),
):
    """Updates password for the currently logged-in user after verifying current password."""
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    current_user.hashed_password = get_password_hash(payload.new_password)
    db.commit()
    return {"status": "success", "message": "Password updated successfully."}


def _build_owner_account_report(owner: User, db: Session) -> dict:
    products = db.query(Product).filter(Product.owner_id == owner.id).all()
    customers = db.query(Customer).filter(Customer.owner_id == owner.id).all()
    sales = db.query(Sale).filter(Sale.owner_id == owner.id).order_by(Sale.created_at.desc()).all()
    active_insights = db.query(Insight).filter(
        Insight.owner_id == owner.id,
        Insight.action_taken == False,
    ).count()

    total_sales = round(sum(s.total_amount for s in sales), 2)
    cash_sales = round(sum(s.total_amount for s in sales if (s.payment_mode or "").lower() == "cash"), 2)
    upi_sales = round(sum(s.total_amount for s in sales if (s.payment_mode or "").lower() == "upi"), 2)
    udhaar_sales = round(sum(s.total_amount for s in sales if (s.payment_mode or "").lower() == "udhaar"), 2)

    inventory_value = round(sum(p.stock * p.cost_price for p in products), 2)
    pending_udhaar = round(sum(c.pending_amount for c in customers), 2)
    high_risk_customers = sum(1 for c in customers if c.trust_tier == "High Risk" or c.risk_score >= 75)

    sale_ids = [s.id for s in sales]
    prod_totals = defaultdict(lambda: {"quantity": 0.0, "revenue": 0.0})
    if sale_ids:
        for si in db.query(SaleItem).filter(SaleItem.sale_id.in_(sale_ids)).all():
            prod_totals[si.product_name]["quantity"] += si.quantity
            prod_totals[si.product_name]["revenue"] += si.subtotal

    top_products = [
        {
            "name": name,
            "quantity": round(vals["quantity"], 2),
            "revenue": round(vals["revenue"], 2),
        }
        for name, vals in sorted(prod_totals.items(), key=lambda kv: kv[1]["revenue"], reverse=True)[:5]
    ]

    pending_customers = [
        {
            "name": c.name,
            "phone": c.phone,
            "pending_amount": round(c.pending_amount, 2),
            "trust_tier": c.trust_tier,
        }
        for c in sorted(customers, key=lambda c: c.pending_amount, reverse=True)
        if c.pending_amount > 0
    ][:5]

    return {
        "generated_at": utcnow_naive().isoformat(),
        "owner": {
            "id": owner.id,
            "username": owner.username,
            "full_name": owner.full_name,
            "store_name": owner.store_name,
            "email": owner.email,
            "phone": owner.phone,
            "address": owner.address or "",
            "upi_id": owner.upi_id or "",
            "gstin": owner.gstin or "",
            "joined_at": owner.created_at.isoformat() if owner.created_at else None,
        },
        "summary": {
            "total_products": len(products),
            "inventory_value": inventory_value,
            "total_orders": len(sales),
            "total_sales": total_sales,
            "cash_sales": cash_sales,
            "upi_sales": upi_sales,
            "udhaar_sales": udhaar_sales,
            "total_customers": len(customers),
            "pending_udhaar": pending_udhaar,
            "high_risk_customers": high_risk_customers,
            "active_insights": active_insights,
        },
        "top_products": top_products,
        "pending_customers": pending_customers,
    }


@router.get("/account-summary")
def get_account_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_authenticated_user),
):
    if current_user.role != "owner":
        raise HTTPException(status_code=403, detail="Only shop owner accounts have store summaries.")
    return _build_owner_account_report(current_user, db)


@router.delete("/account")
def delete_shop_owner_account(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_authenticated_user),
):
    if current_user.role != "owner":
        raise HTTPException(status_code=403, detail="Admin accounts cannot be self-deleted here.")

    report = _build_owner_account_report(current_user, db)
    delete_owner_and_data(current_user.id, db)

    return {
        "status": "deleted",
        "message": "Your shop account has been deleted. Here is your final account report.",
        "report": report,
    }
