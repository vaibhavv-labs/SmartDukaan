"""College-demo simulations for external business integrations.

These endpoints never contact GSTN, payment gateways, banks, messaging services,
or cloud providers. They make demo state explicit for presentations.
"""
from datetime import datetime
from uuid import uuid4
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from app.auth import get_active_owner_id
from app.models import User
from app.database import get_db
from sqlalchemy.orm import Session

router = APIRouter(prefix="/api/v1/demo", tags=["College Demo Integrations"])

class GstDemoRequest(BaseModel):
    invoice_no: str
    amount: float = Field(gt=0)

class MessageDemoRequest(BaseModel):
    channel: str
    recipient: str
    message: str

class PaymentDemoRequest(BaseModel):
    invoice_no: str
    amount: float = Field(gt=0)

@router.post("/gst-document")
def generate_demo_gst_document(payload: GstDemoRequest, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    owner = db.query(User).filter(User.id == owner_id).first()
    stamp = datetime.now().strftime("%Y%m%d%H%M%S")
    return {"demo": True, "message": "Demo only — not submitted to GSTN.", "invoice_no": payload.invoice_no, "gstin": owner.gstin if owner else "", "taxable_amount": payload.amount, "cgst": round(payload.amount * .09, 2), "sgst": round(payload.amount * .09, 2), "irn": f"DEMO-IRN-{stamp}-{uuid4().hex[:6].upper()}", "eway_bill_no": f"DEMO-EWB-{stamp[-10:]}", "status": "DEMO GENERATED"}

@router.post("/message")
def simulate_message(payload: MessageDemoRequest):
    return {"demo": True, "channel": payload.channel.upper(), "recipient": payload.recipient, "message": payload.message, "status": "SIMULATED QUEUED", "note": "No message was sent."}

@router.post("/payment-confirmation")
def simulate_payment_confirmation(payload: PaymentDemoRequest):
    return {"demo": True, "invoice_no": payload.invoice_no, "amount": payload.amount, "gateway_reference": f"DEMO-PAY-{uuid4().hex[:10].upper()}", "status": "SIMULATED SUCCESS", "note": "No real payment was collected or verified."}

@router.post("/bank-sync")
def simulate_bank_sync():
    return {"demo": True, "provider": "Demo Bank API", "status": "SIMULATED SYNC COMPLETE", "transactions_found": 3, "matched": 2, "unmatched": 1, "note": "No bank account was connected."}

@router.post("/cloud-sync")
def simulate_cloud_sync():
    return {"demo": True, "provider": "Demo Cloud", "status": "SIMULATED BACKUP COMPLETE", "devices": ["Shop counter", "Owner mobile"], "note": "No data was uploaded externally."}
