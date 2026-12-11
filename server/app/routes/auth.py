"""
KiranaMind AI — Auth & Profile Routes
"""

from collections import defaultdict
from datetime import timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import User, Product, Customer, Sale, SaleItem, Insight, OtpChallenge
from app.schemas import (
    UserCreate,
    UserUpdate,
    UserResponse,
    LoginRequest,
    OtpRequestPayload,
    OtpVerifyPayload,
    FirebasePhoneLoginRequest,
    ResetPasswordRequest,
    Token,
)
from app.auth import (
    verify_password,
    get_password_hash,
    create_access_token,
    require_current_user,
    delete_owner_and_data,
)
from app.config import get_settings
from app.services.intelligence import utcnow_naive
from app.services.sms_service import (
    SmsConfigurationError,
    SmsDeliveryError,
    generate_otp_code,
    hash_otp_code,
    mask_phone,
    normalize_phone,
    send_otp_sms,
    verify_otp_hash,
)
from app.services.firebase_auth_service import (
    FirebaseAuthConfigurationError,
    FirebaseAuthVerificationError,
    verify_firebase_id_token,
)

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])


@router.post("/forgot-password")
def forgot_password():
    """Do not permit account takeover without a verified recovery channel."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Password recovery is not configured. Contact an administrator to reset your password.",
    )


def _find_user_by_phone(db: Session, normalized_phone: str, role: Optional[str] = None) -> Optional[User]:
    if len(normalized_phone) < 10:
        return None
    query = db.query(User)
    if role:
        query = query.filter(User.role == role)
    for candidate in query.order_by(User.id.asc()).all():
        if normalize_phone(candidate.phone or "") == normalized_phone:
            return candidate
    return None


@router.post("/register", response_model=Token)
def register(user_data: UserCreate, db: Session = Depends(get_db)):
    username = user_data.username.strip()
    email = user_data.email.strip().lower()
    existing = db.query(User).filter(
        (User.username == username) | (User.email == email)
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username or email already registered",
        )

    phone_to_store = user_data.phone
    if "phone" in user_data.model_fields_set and user_data.phone:
        normalized_phone = normalize_phone(user_data.phone)
        if len(normalized_phone) < 10:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Please enter a valid 10-digit mobile number.",
            )
        if _find_user_by_phone(db, normalized_phone):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mobile number is already registered with another account.",
            )
        phone_to_store = normalized_phone

    new_user = User(
        username=username,
        email=email,
        hashed_password=get_password_hash(user_data.password),
        full_name=user_data.full_name,
        store_name=user_data.store_name,
        phone=phone_to_store,
        address=user_data.address,
        upi_id=user_data.upi_id,
        gstin=user_data.gstin,
        role="owner",
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    token = create_access_token({"sub": new_user.username, "role": new_user.role})
    return Token(access_token=token, user=new_user)


@router.post("/login", response_model=Token)
def login(login_data: LoginRequest, db: Session = Depends(get_db)):
    identifier = login_data.username.strip()
    user = db.query(User).filter(
        (User.username == identifier) | (User.email == identifier.lower())
    ).first()
    if not user:
        norm_phone = normalize_phone(identifier)
        if len(norm_phone) >= 10:
            user = _find_user_by_phone(db, norm_phone, role=login_data.role) or _find_user_by_phone(db, norm_phone)

    if not user or not verify_password(login_data.password, user.hashed_password):
        settings = get_settings()
        if not settings.allow_demo_auth or settings.app_env.lower() in {"production", "prod"}:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Incorrect username, mobile number, or password",
            )
        # Local demonstration mode deliberately accepts any non-empty details.
        # It never applies in production, where the configuration validator
        # requires ALLOW_DEMO_AUTH=false.
        requested_role = login_data.role or "owner"
        user = db.query(User).filter(User.role == requested_role).order_by(User.id.asc()).first()
        if not user:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"No demo {requested_role} account is available yet.",
            )
    if login_data.role and user.role != login_data.role:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account is not registered for the selected login mode")

    token = create_access_token({"sub": user.username, "role": user.role})
    return Token(access_token=token, user=user)


@router.get("/otp/status")
def otp_status():
    """Report whether mobile SMS OTP or Firebase Phone Auth is configured."""
    settings = get_settings()
    provider = settings.sms_otp_provider.strip().lower()
    firebase_enabled = bool(settings.firebase_project_id.strip())
    return {
        "enabled": bool(provider or firebase_enabled),
        "provider": provider or ("firebase" if firebase_enabled else None),
        "firebase_enabled": firebase_enabled,
        "local_dev_console": provider == "console" and settings.app_env.lower() not in {"production", "prod"},
    }


@router.post("/firebase/phone", response_model=Token)
def login_with_firebase_phone(payload: FirebasePhoneLoginRequest, db: Session = Depends(get_db)):
    """Verify a Firebase Phone Auth ID token and issue a SmartDukaan JWT for the matching account."""
    try:
        claims = verify_firebase_id_token(payload.id_token)
    except FirebaseAuthConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except FirebaseAuthVerificationError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    normalized_phone = normalize_phone(str(claims.get("phone_number") or ""))
    if len(normalized_phone) < 10:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Verified Firebase phone number is invalid.")

    role = payload.role or "owner"
    user = _find_user_by_phone(db, normalized_phone, role=role)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account is registered with this mobile number. Please register first.",
        )

    token = create_access_token({"sub": user.username, "role": user.role})
    return Token(access_token=token, user=user)


@router.post("/otp/request")
def request_mobile_otp(payload: OtpRequestPayload, db: Session = Depends(get_db)):
    """Generate and deliver a 6-digit SMS OTP for a registered user's mobile number."""
    normalized_phone = normalize_phone(payload.phone)
    if len(normalized_phone) < 10:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter a valid 10-digit mobile number.")

    role = payload.role or "owner"
    user = _find_user_by_phone(db, normalized_phone, role=role)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account is registered with this mobile number. Please register first.",
        )

    now = utcnow_naive()
    recent = (
        db.query(OtpChallenge)
        .filter(
            OtpChallenge.phone == normalized_phone,
            OtpChallenge.role == role,
            OtpChallenge.consumed == False,
            OtpChallenge.created_at > now - timedelta(seconds=30),
        )
        .order_by(OtpChallenge.id.desc())
        .first()
    )
    if recent:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Please wait 30 seconds before requesting another OTP.",
        )

    db.query(OtpChallenge).filter(
        OtpChallenge.phone == normalized_phone,
        OtpChallenge.role == role,
        OtpChallenge.consumed == False,
    ).update({"consumed": True}, synchronize_session=False)

    settings = get_settings()
    otp_code = generate_otp_code()
    challenge = OtpChallenge(
        phone=normalized_phone,
        role=role,
        code_hash=hash_otp_code(normalized_phone, role, otp_code),
        expires_at=now + timedelta(seconds=settings.otp_expiry_seconds),
        created_at=now,
    )
    db.add(challenge)
    db.flush()

    try:
        provider = send_otp_sms(normalized_phone, otp_code)
    except SmsConfigurationError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SmsDeliveryError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    db.commit()
    return {
        "status": "sent",
        "phone": mask_phone(normalized_phone),
        "provider": provider,
        "expires_in_seconds": settings.otp_expiry_seconds,
        "message": (
            f"OTP generated in local dev server logs for {mask_phone(normalized_phone)}."
            if provider == "console"
            else f"OTP sent to {mask_phone(normalized_phone)}."
        ),
    }


@router.post("/otp/verify", response_model=Token)
def verify_mobile_otp(payload: OtpVerifyPayload, db: Session = Depends(get_db)):
    """Verify a 6-digit SMS OTP and return a JWT access token."""
    normalized_phone = normalize_phone(payload.phone)
    if len(normalized_phone) < 10:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter a valid 10-digit mobile number.")

    role = payload.role or "owner"
    user = _find_user_by_phone(db, normalized_phone, role=role)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No account found for this mobile number.")

    challenge = (
        db.query(OtpChallenge)
        .filter(
            OtpChallenge.phone == normalized_phone,
            OtpChallenge.role == role,
            OtpChallenge.consumed == False,
        )
        .order_by(OtpChallenge.id.desc())
        .first()
    )
    if not challenge:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active OTP found. Please request a new OTP.")

    now = utcnow_naive()
    if now > challenge.expires_at:
        challenge.consumed = True
        db.commit()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="OTP has expired. Please request a new OTP.")

    if challenge.attempts >= 5:
        challenge.consumed = True
        db.commit()
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many failed attempts. Request a new OTP.")

    if not verify_otp_hash(normalized_phone, role, payload.otp, challenge.code_hash):
        challenge.attempts += 1
        if challenge.attempts >= 5:
            challenge.consumed = True
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid OTP code.")

    challenge.consumed = True
    db.commit()
    token = create_access_token({"sub": user.username, "role": user.role})
    return Token(access_token=token, user=user)


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(require_current_user)):
    return current_user


@router.put("/profile", response_model=UserResponse)
def update_profile(
    updates: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_current_user),
):
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(current_user, field, value)

    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_current_user),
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
    sales = (
        db.query(Sale)
        .filter(Sale.owner_id == owner.id, Sale.is_returned == False)
        .order_by(Sale.created_at.desc())
        .all()
    )
    active_insights = db.query(Insight).filter(
        Insight.owner_id == owner.id,
        Insight.action_taken == False,
    ).count()

    total_sales = round(sum(s.total_amount for s in sales), 2)
    cash_sales = upi_sales = udhaar_sales = 0.0
    for s in sales:
        if s.payments:
            for payment in s.payments:
                mode = (payment.mode or "").lower()
                if mode == "cash":
                    cash_sales += float(payment.amount or 0.0)
                elif mode == "upi":
                    upi_sales += float(payment.amount or 0.0)
                elif mode == "udhaar":
                    udhaar_sales += float(payment.amount or 0.0)
        else:
            mode = (s.payment_mode or "").lower()
            if mode == "cash":
                cash_sales += float(s.total_amount or 0.0)
            elif mode == "upi":
                upi_sales += float(s.total_amount or 0.0)
            elif mode == "udhaar":
                udhaar_sales += float(s.total_amount or 0.0)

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
            "cash_sales": round(cash_sales, 2),
            "upi_sales": round(upi_sales, 2),
            "udhaar_sales": round(udhaar_sales, 2),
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
    current_user: User = Depends(require_current_user),
):
    if current_user.role != "owner":
        raise HTTPException(status_code=403, detail="Only shop owner accounts have store summaries.")
    return _build_owner_account_report(current_user, db)


@router.delete("/account")
def delete_shop_owner_account(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_current_user),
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
