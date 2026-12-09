"""
KiranaMind AI — Authentication & Security
Password hashing, JWT token creation, verification and dependencies.
"""

from datetime import datetime, timedelta
from typing import Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.orm import Session
from app.config import get_settings
from app.database import get_db
from app.models import User, Product, Customer, KhataTransaction, Sale, SaleItem, Insight, BillScanRecord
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
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=settings.access_token_expire_minutes)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return encoded_jwt


def get_current_user(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """
    Returns authenticated user. If a Bearer token is supplied, validates it strictly.
    If no token is provided, falls back to default demo shop owner for Swagger/offline dev.
    """
    if token:
        try:
            payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
            username: str = payload.get("sub")
            if not username:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid authentication token",
                )
        except JWTError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired authentication token",
            )

        user = db.query(User).filter(User.username == username).first()
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authenticated user no longer exists",
            )
        return user

    # Fallback to default shop owner only when no token was supplied
    demo_owner = db.query(User).filter(User.role == "owner").order_by(User.id.asc()).first()
    return demo_owner or db.query(User).first()


def get_authenticated_user(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Strictly requires a valid Bearer JWT token."""
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    try:
        payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
        username: str = payload.get("sub")
        if not username:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

    user = db.query(User).filter(User.username == username).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user


def require_admin(current_user: User = Depends(get_authenticated_user)) -> User:
    """Restricts endpoint access to authenticated platform admins."""
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return current_user


def get_active_owner_id(
    current_user: Optional[User] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Optional[int]:
    """Returns the active shop owner's user ID for tenant-scoped store queries."""
    if current_user:
        if current_user.role == "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Store endpoints require a shop owner account.",
            )
        return current_user.id
    first_owner = db.query(User).filter(User.role == "owner").order_by(User.id.asc()).first()
    return first_owner.id if first_owner else None


def delete_owner_and_data(owner_id: int, db: Session) -> None:
    """Deletes a shop owner user and all tenant-scoped store records cleanly."""
    sale_ids = [row[0] for row in db.query(Sale.id).filter(Sale.owner_id == owner_id).all()]
    if sale_ids:
        db.query(SaleItem).filter(SaleItem.sale_id.in_(sale_ids)).delete(synchronize_session=False)
    db.query(Sale).filter(Sale.owner_id == owner_id).delete(synchronize_session=False)

    customer_ids = [row[0] for row in db.query(Customer.id).filter(Customer.owner_id == owner_id).all()]
    if customer_ids:
        db.query(KhataTransaction).filter(KhataTransaction.customer_id.in_(customer_ids)).delete(synchronize_session=False)
    db.query(Customer).filter(Customer.owner_id == owner_id).delete(synchronize_session=False)

    db.query(Product).filter(Product.owner_id == owner_id).delete(synchronize_session=False)
    db.query(Insight).filter(Insight.owner_id == owner_id).delete(synchronize_session=False)
    db.query(BillScanRecord).filter(BillScanRecord.owner_id == owner_id).delete(synchronize_session=False)
    db.query(User).filter(User.id == owner_id).delete(synchronize_session=False)
    db.commit()
