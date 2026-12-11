"""Operating expense and basic financial-report endpoints."""
from datetime import date
from typing import List
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.auth import get_active_owner_id
from app.database import get_db
from app.models import Expense, Sale, Purchase
from app.schemas import ExpenseCreate, ExpenseResponse

router = APIRouter(prefix="/api/v1/expenses", tags=["Expenses & Reports"])


@router.get("/", response_model=List[ExpenseResponse])
def list_expenses(db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    return db.query(Expense).filter(Expense.owner_id == owner_id).order_by(Expense.expense_date.desc(), Expense.id.desc()).limit(200).all()


@router.post("/", response_model=ExpenseResponse, status_code=status.HTTP_201_CREATED)
def create_expense(payload: ExpenseCreate, db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    expense = Expense(owner_id=owner_id, **payload.model_dump(exclude={"expense_date"}), expense_date=payload.expense_date or date.today())
    db.add(expense)
    db.commit()
    db.refresh(expense)
    return expense


@router.get("/report/profit-loss")
def profit_loss_report(db: Session = Depends(get_db), owner_id: int = Depends(get_active_owner_id)):
    sales = db.query(Sale).filter(Sale.owner_id == owner_id, Sale.is_returned == False).all()
    purchases = db.query(Purchase).filter(Purchase.owner_id == owner_id).all()
    expenses = db.query(Expense).filter(Expense.owner_id == owner_id).all()
    revenue = round(sum(s.total_amount for s in sales), 2)
    stock_purchases = round(sum(p.total_amount for p in purchases), 2)
    operating_expenses = round(sum(e.amount for e in expenses), 2)
    return {"revenue": revenue, "stock_purchases": stock_purchases, "operating_expenses": operating_expenses, "net_cash_view": round(revenue - stock_purchases - operating_expenses, 2), "note": "Cash view; inventory purchases are shown when recorded, not COGS accounting."}
