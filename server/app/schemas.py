"""
KiranaMind AI — Pydantic Schemas for Request & Response validation
"""

from datetime import datetime, date
from typing import Optional, List, Dict, Any, Literal
from pydantic import BaseModel, ConfigDict, Field


# ==========================================
# AUTH / USER SCHEMAS
# ==========================================
class UserBase(BaseModel):
    username: str = Field(..., min_length=2, max_length=50)
    email: str = Field(..., min_length=3, max_length=100)
    full_name: Optional[str] = "Rajesh Sharma"
    store_name: Optional[str] = "Sharma General Store"
    phone: Optional[str] = "9876543210"
    address: Optional[str] = "Shop #4, Main Market, Delhi"
    upi_id: Optional[str] = "rajesh.sharma@okhdfcbank"
    gstin: Optional[str] = Field(default="", max_length=30)


class UserCreate(UserBase):
    password: str = Field(..., min_length=8, max_length=128)


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    store_name: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    upi_id: Optional[str] = None
    gstin: Optional[str] = Field(default=None, max_length=30)


class UserResponse(UserBase):
    id: int
    role: str = "owner"
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class TokenPayload(BaseModel):
    sub: Optional[str] = None
    exp: Optional[int] = None


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=1, max_length=128)
    role: Optional[str] = None


class OtpRequestPayload(BaseModel):
    phone: str = Field(..., min_length=10, max_length=20)
    role: Optional[Literal["owner", "admin"]] = "owner"


class OtpVerifyPayload(BaseModel):
    phone: str = Field(..., min_length=10, max_length=20)
    otp: str = Field(..., min_length=6, max_length=6, pattern=r"^\d{6}$")
    role: Optional[Literal["owner", "admin"]] = "owner"


class FirebasePhoneLoginRequest(BaseModel):
    id_token: str = Field(..., min_length=20, max_length=8192)
    role: Optional[Literal["owner", "admin"]] = "owner"


class ResetPasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=128)


class AdminShopOwnerSummary(BaseModel):
    id: int
    username: str
    email: str
    full_name: Optional[str] = None
    store_name: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    upi_id: Optional[str] = None
    gstin: Optional[str] = ""
    created_at: datetime
    total_sales: float = 0.0
    total_orders: int = 0
    total_debt: float = 0.0
    customers_count: int = 0
    products_count: int = 0


class AdminOverviewStats(BaseModel):
    total_owners: int
    total_sales: float
    total_debt: float
    total_orders: int


class AdminShopOwnersResponse(BaseModel):
    summary: AdminOverviewStats
    shop_owners: List[AdminShopOwnerSummary]


# ==========================================
# INVENTORY / PRODUCT SCHEMAS
# ==========================================
class ProductBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    name_hindi: Optional[str] = None
    category: str = Field(..., min_length=1, max_length=50)
    stock: float = Field(default=0.0, ge=0)
    unit: str = "pcs"
    cost_price: float = Field(default=0.0, ge=0)
    sell_price: float = Field(default=0.0, ge=0)
    min_stock: float = Field(default=5.0, ge=0)
    expiry_date: Optional[date] = None
    barcode: Optional[str] = None


class ProductCreate(ProductBase):
    pass


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    name_hindi: Optional[str] = None
    category: Optional[str] = Field(default=None, min_length=1, max_length=50)
    stock: Optional[float] = Field(default=None, ge=0)
    unit: Optional[str] = None
    cost_price: Optional[float] = Field(default=None, ge=0)
    sell_price: Optional[float] = Field(default=None, ge=0)
    min_stock: Optional[float] = Field(default=None, ge=0)
    expiry_date: Optional[date] = None
    barcode: Optional[str] = None


class ProductResponse(ProductBase):
    id: int
    last_sold_date: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SupplierBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    phone: Optional[str] = Field(default=None, max_length=20)
    gstin: Optional[str] = Field(default=None, max_length=30)
    address: Optional[str] = Field(default=None, max_length=255)


class SupplierCreate(SupplierBase):
    pass


class SupplierResponse(SupplierBase):
    id: int
    pending_amount: float
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class SupplierPaymentCreate(BaseModel):
    amount: float = Field(..., gt=0)
    payment_mode: str = "Cash"
    note: Optional[str] = Field(default=None, max_length=255)


class PurchaseItemCreate(BaseModel):
    product_id: int
    quantity: float = Field(..., gt=0)
    cost_price: float = Field(..., ge=0)


class PurchaseItemResponse(PurchaseItemCreate):
    id: int
    subtotal: float
    model_config = ConfigDict(from_attributes=True)


class PurchaseCreate(BaseModel):
    supplier_id: int
    bill_number: Optional[str] = Field(default=None, max_length=80)
    payment_mode: str = "Cash"
    paid_amount: float = Field(default=0.0, ge=0)
    items: List[PurchaseItemCreate] = Field(..., min_length=1)


class PurchaseResponse(BaseModel):
    id: int
    supplier_id: int
    bill_number: Optional[str] = None
    total_amount: float
    paid_amount: float
    due_amount: float
    payment_mode: str
    created_at: datetime
    items: List[PurchaseItemResponse] = Field(default_factory=list)
    model_config = ConfigDict(from_attributes=True)


class ExpenseCreate(BaseModel):
    category: str = Field(..., min_length=1, max_length=80)
    amount: float = Field(..., gt=0)
    payment_mode: str = "Cash"
    note: Optional[str] = Field(default=None, max_length=255)
    expense_date: Optional[date] = None


class ExpenseResponse(ExpenseCreate):
    id: int
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# ==========================================
# KHATA / CUSTOMER SCHEMAS
# ==========================================
class CustomerBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    phone: str = Field(..., min_length=5, max_length=20)
    address: Optional[str] = None
    credit_limit: float = Field(default=5000.0, ge=0)


class CustomerCreate(CustomerBase):
    pending_amount: Optional[float] = Field(default=0.0, ge=0)


class CustomerUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    phone: Optional[str] = Field(default=None, min_length=5, max_length=20)
    address: Optional[str] = None
    credit_limit: Optional[float] = Field(default=None, ge=0)


class KhataTransactionCreate(BaseModel):
    type: str  # "GIVEN" (Udhaar added) or "RECEIVED" (Jama paid)
    amount: float = Field(..., gt=0)
    note: Optional[str] = None
    payment_mode: Optional[str] = "Cash"


class KhataTransactionResponse(BaseModel):
    id: int
    customer_id: int
    type: str
    amount: float
    balance_after: float
    note: Optional[str] = None
    payment_mode: str
    date: datetime

    model_config = ConfigDict(from_attributes=True)


class CustomerResponse(CustomerBase):
    id: int
    pending_amount: float
    risk_score: float
    trust_tier: str
    last_payment_date: Optional[datetime] = None
    created_at: datetime
    transactions: List[KhataTransactionResponse] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# SALES & BILLING SCHEMAS
# ==========================================
class SaleItemCreate(BaseModel):
    product_id: Optional[int] = None
    product_name: str = Field(..., min_length=1)
    quantity: float = Field(default=1.0, gt=0)
    unit: str = "pcs"
    unit_price: float = Field(..., ge=0)
    subtotal: float = Field(..., ge=0)


class SaleItemResponse(BaseModel):
    id: int
    product_id: Optional[int] = None
    product_name: str
    quantity: float
    unit: str
    unit_price: float
    subtotal: float

    model_config = ConfigDict(from_attributes=True)


class SalePaymentCreate(BaseModel):
    mode: str
    amount: float = Field(..., gt=0)


class SalePaymentResponse(SalePaymentCreate):
    id: int

    model_config = ConfigDict(from_attributes=True)


class SaleCreate(BaseModel):
    customer_id: Optional[int] = None
    customer_name: Optional[str] = "Walk-in Customer"
    payment_mode: str = "Cash"  # "Cash", "UPI", "Udhaar"
    items: List[SaleItemCreate] = Field(..., min_length=1)
    total_amount: float = Field(..., ge=0)
    discount_amount: float = Field(default=0.0, ge=0)
    round_off_amount: float = Field(default=0.0, ge=-1, le=1)
    payments: List[SalePaymentCreate] = Field(default_factory=list, max_length=3)
    notes: Optional[str] = None


class SaleResponse(BaseModel):
    id: int
    invoice_no: str
    customer_id: Optional[int] = None
    customer_name: Optional[str] = None
    total_amount: float
    subtotal_amount: float = 0.0
    discount_amount: float = 0.0
    round_off_amount: float = 0.0
    payment_mode: str
    items_count: int
    notes: Optional[str] = None
    is_returned: bool = False
    returned_at: Optional[datetime] = None
    created_at: datetime
    items: List[SaleItemResponse] = Field(default_factory=list)
    payments: List[SalePaymentResponse] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# INSIGHT SCHEMAS
# ==========================================
class InsightResponse(BaseModel):
    id: int
    type: str
    severity: str
    title: str
    description: str
    capital_at_risk: float
    recommended_action: Optional[str] = None
    action_taken: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# AI / MULTI-MODAL SCHEMAS
# ==========================================
class VoiceParseRequest(BaseModel):
    audio_text: str = Field(..., min_length=1, max_length=2_000)  # e.g. "Rahul ko 2 Parle-G aur 1kg chawal udhaar"
    language: Optional[str] = "hinglish"


class ParsedVoiceItem(BaseModel):
    product_id: Optional[int] = None
    product_name: str
    quantity: float = 1.0
    unit: str = "pcs"
    unit_price: float = 0.0
    subtotal: float = 0.0


class VoiceParseResponse(BaseModel):
    original_text: str
    customer_name: Optional[str] = None
    customer_id: Optional[int] = None
    payment_mode: str = "Cash"  # "Cash", "UPI", "Udhaar"
    items: List[ParsedVoiceItem] = Field(default_factory=list)
    total_amount: float = 0.0
    confidence_score: float = 0.95


class BillScanItem(BaseModel):
    product_name: str
    quantity: float = Field(..., ge=0)
    unit: str
    cost_price: float = Field(..., ge=0)
    mrp: float = Field(..., ge=0)
    total: float = Field(..., ge=0)
    category: str


class BillScanResponse(BaseModel):
    supplier_name: str
    bill_number: str
    bill_date: str
    items: List[BillScanItem]
    total_amount: float
    status: Literal["success", "needs_review"] = "success"


class ApplyBillItem(BaseModel):
    product_name: str = Field(..., min_length=1)
    quantity: float = Field(..., gt=0)
    cost_price: float = Field(default=0.0, ge=0)
    mrp: float = Field(..., gt=0)
    category: Optional[str] = "Grocery"
    unit: Optional[str] = "pkt"


class ApplyBillRequest(BaseModel):
    items: List[ApplyBillItem] = Field(..., min_length=1)


class KhataScanEntry(BaseModel):
    customer_name: str = Field(..., min_length=1)
    amount: float = Field(..., gt=0)
    note: Optional[str] = ""
    type: Literal["GIVEN", "RECEIVED"] = "GIVEN"


class KhataScanResponse(BaseModel):
    entries: List[KhataScanEntry]
    total_given: float
    total_received: float
    status: Literal["success", "needs_review"] = "success"


class ApplyKhataRequest(BaseModel):
    entries: List[KhataScanEntry] = Field(..., min_length=1)


class AIChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2_000)
    conversation_history: Optional[List[Dict[str, str]]] = Field(default_factory=list, max_length=30)


class AIChatResponse(BaseModel):
    reply: str
    suggested_actions: Optional[List[str]] = Field(default_factory=list)
    data_snapshot: Optional[Dict[str, Any]] = None


class AIStatusResponse(BaseModel):
    provider: Literal["gemini", "ollama"]
    model: str
    local: bool
    configured: bool
    runtime_available: bool
    model_available: Optional[bool] = None


# ==========================================
# DASHBOARD OVERVIEW SCHEMA
# ==========================================
class DashboardStats(BaseModel):
    today_sales: float
    today_orders: int
    today_cash: float = 0.0
    today_upi: float = 0.0
    today_udhaar: float = 0.0
    pending_udhaar: float
    high_risk_customers: int = 0
    critical_alerts: int
    low_stock_count: int
    dead_stock_count: int = 0
    expiring_soon_count: int
    weekly_sales_chart: List[Dict[str, Any]]
    top_selling_products: List[Dict[str, Any]]
    payment_split: List[Dict[str, Any]] = Field(default_factory=list)
    recent_transactions: List[Dict[str, Any]]
