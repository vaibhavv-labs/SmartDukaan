"""
KiranaMind AI — Authentication & Security
Password hashing, JWT token creation, verification and dependencies.
"""

from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.orm import Session
from app.config import get_settings
from app.database import get_db
from app.models import (
    User,
    Product,
    Customer,
    KhataTransaction,
    Sale,
    SaleItem,
    SalePayment,
    Supplier,
    Purchase,
    PurchaseItem,
    Expense,
    Insight,
    BillScanRecord,
)
from app.schemas import TokenPayload

settings = get_settings()

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=settings.access_token_expire_minutes)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return encoded_jwt


def get_current_user(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """
    Returns authenticated user. If no token provided, returns default demo admin user
    so offline/development kirana store usage is seamless without hard auth walls.
    """
    if token:
        try:
            payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
            username: str = payload.get("sub")
            if username:
                user = db.query(User).filter(User.username == username).first()
                if user:
                    return user
        except JWTError:
            pass

    # Local single-store development can use the seeded owner without a login UI.
    # Deployments must set ALLOW_DEMO_AUTH=false and provide a valid JWT.
    if settings.allow_demo_auth:
        return db.query(User).first()
    return None


def require_current_user(current_user: Optional[User] = Depends(get_current_user)) -> User:
    """Require authenticated access when demo mode has been disabled."""
    if not current_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return current_user


def require_admin(current_user: User = Depends(require_current_user)) -> User:
    if current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return current_user


def get_active_owner_id(current_user: User = Depends(require_current_user)) -> int:
    if current_user.role != "owner":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Store endpoints require a shop owner account")
    return current_user.id


def clear_owner_store_data(owner_id: int, db: Session) -> None:
    """Remove all store-scoped records belonging to one shop owner."""
    sale_ids = [row[0] for row in db.query(Sale.id).filter(Sale.owner_id == owner_id)]
    if sale_ids:
        db.query(SalePayment).filter(SalePayment.sale_id.in_(sale_ids)).delete(synchronize_session=False)
        db.query(SaleItem).filter(SaleItem.sale_id.in_(sale_ids)).delete(synchronize_session=False)
    db.query(Sale).filter(Sale.owner_id == owner_id).delete(synchronize_session=False)

    purchase_ids = [row[0] for row in db.query(Purchase.id).filter(Purchase.owner_id == owner_id)]
    if purchase_ids:
        db.query(PurchaseItem).filter(PurchaseItem.purchase_id.in_(purchase_ids)).delete(synchronize_session=False)
    db.query(Purchase).filter(Purchase.owner_id == owner_id).delete(synchronize_session=False)
    db.query(Supplier).filter(Supplier.owner_id == owner_id).delete(synchronize_session=False)
    db.query(Expense).filter(Expense.owner_id == owner_id).delete(synchronize_session=False)

    customer_ids = [row[0] for row in db.query(Customer.id).filter(Customer.owner_id == owner_id)]
    if customer_ids:
        db.query(KhataTransaction).filter(KhataTransaction.customer_id.in_(customer_ids)).delete(synchronize_session=False)
    db.query(Customer).filter(Customer.owner_id == owner_id).delete(synchronize_session=False)
    db.query(Product).filter(Product.owner_id == owner_id).delete(synchronize_session=False)
    db.query(Insight).filter(Insight.owner_id == owner_id).delete(synchronize_session=False)
    db.query(BillScanRecord).filter(BillScanRecord.owner_id == owner_id).delete(synchronize_session=False)


def delete_owner_and_data(owner_id: int, db: Session) -> None:
    clear_owner_store_data(owner_id, db)
    db.query(User).filter(User.id == owner_id).delete(synchronize_session=False)
    db.commit()
