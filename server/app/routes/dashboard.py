"""
KiranaMind AI — Dashboard & Analytics API Routes
"""

from datetime import datetime, date, timedelta
from collections import defaultdict
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Product, Customer, Sale, SaleItem, Insight
from app.schemas import DashboardStats
from app.services.intelligence import get_dead_stock_products, utcnow_naive

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])


@router.get("/stats", response_model=DashboardStats)
def get_dashboard_metrics(db: Session = Depends(get_db)):
    now = utcnow_naive()
    today_start = datetime(now.year, now.month, now.day)

    # 1. Today's sales & payment breakdown
    all_sales = db.query(Sale).order_by(Sale.created_at.desc()).all()
    today_sales_objs = [s for s in all_sales if s.created_at and s.created_at >= today_start]

    today_sales_total = sum(s.total_amount for s in today_sales_objs)
    today_orders_count = len(today_sales_objs)
    today_cash = sum(s.total_amount for s in today_sales_objs if (s.payment_mode or "").lower() == "cash")
    today_upi = sum(s.total_amount for s in today_sales_objs if (s.payment_mode or "").lower() == "upi")
    today_udhaar = sum(s.total_amount for s in today_sales_objs if (s.payment_mode or "").lower() == "udhaar")

    # 2. Pending Udhaar & high-risk customers
    customers = db.query(Customer).all()
    pending_udhaar = sum(c.pending_amount for c in customers)
    high_risk_customers = sum(
        1 for c in customers if c.trust_tier == "High Risk" or c.risk_score >= 75
    )

    # 3. Critical Alerts
    critical_alerts = db.query(Insight).filter(
        Insight.severity == "critical",
        Insight.action_taken == False,
    ).count()

    # 4. Inventory counts
    products = db.query(Product).all()
    low_stock = sum(1 for p in products if 0 < p.stock <= p.min_stock)
    today_d = date.today()
    expiring_soon = sum(
        1
        for p in products
        if p.stock > 0 and p.expiry_date and (p.expiry_date - today_d).days <= 15
    )
    dead_stock_count = len(get_dead_stock_products(db, products=products, now=now))

    # 5. Weekly Sales Chart (last 7 days from DB)
    day_buckets = {}
    for offset in range(6, -1, -1):
        d = (now - timedelta(days=offset)).date()
        day_buckets[d] = {
            "day": d.strftime("%a"),
            "date": d.isoformat(),
            "revenue": 0.0,
            "cash": 0.0,
            "upi": 0.0,
            "udhaar": 0.0,
            "sales": 0,
        }

    for s in all_sales:
        if s.created_at:
            s_date = s.created_at.date()
            if s_date in day_buckets:
                b = day_buckets[s_date]
                b["revenue"] = round(b["revenue"] + s.total_amount, 2)
                b["sales"] += 1
                mode = (s.payment_mode or "cash").lower()
                if mode == "cash":
                    b["cash"] = round(b["cash"] + s.total_amount, 2)
                elif mode == "upi":
                    b["upi"] = round(b["upi"] + s.total_amount, 2)
                elif mode == "udhaar":
                    b["udhaar"] = round(b["udhaar"] + s.total_amount, 2)

    weekly_chart = list(day_buckets.values())

    # 6. Payment split across all sales
    total_cash = sum(s.total_amount for s in all_sales if (s.payment_mode or "").lower() == "cash")
    total_upi = sum(s.total_amount for s in all_sales if (s.payment_mode or "").lower() == "upi")
    total_udhaar = sum(s.total_amount for s in all_sales if (s.payment_mode or "").lower() == "udhaar")
    payment_split = [
        {"name": "Cash", "value": round(total_cash, 2)},
        {"name": "UPI", "value": round(total_upi, 2)},
        {"name": "Udhaar", "value": round(total_udhaar, 2)},
    ]

    # 7. Top selling products from SaleItem records
    prod_totals = defaultdict(lambda: {"sales_count": 0.0, "revenue": 0.0})
    for si in db.query(SaleItem).all():
        prod_totals[si.product_name]["sales_count"] += si.quantity
        prod_totals[si.product_name]["revenue"] += si.subtotal

    top_products = [
        {
            "name": name,
            "sales_count": round(vals["sales_count"], 2),
            "revenue": round(vals["revenue"], 2),
        }
        for name, vals in sorted(
            prod_totals.items(), key=lambda kv: kv[1]["revenue"], reverse=True
        )[:5]
    ]

    # 8. Recent Transactions
    recent_transactions = [
        {
            "id": s.id,
            "invoice_no": s.invoice_no,
            "customer_name": s.customer_name or "Walk-in Customer",
            "total_amount": s.total_amount,
            "payment_mode": s.payment_mode,
            "items_count": s.items_count,
            "items": [
                {"name": it.product_name, "qty": it.quantity, "price": it.unit_price}
                for it in s.items
            ],
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "time": s.created_at.strftime("%I:%M %p") if s.created_at else "Just now",
        }
        for s in all_sales[:6]
    ]

    return DashboardStats(
        today_sales=round(today_sales_total, 2),
        today_orders=today_orders_count,
        today_cash=round(today_cash, 2),
        today_upi=round(today_upi, 2),
        today_udhaar=round(today_udhaar, 2),
        pending_udhaar=round(pending_udhaar, 2),
        high_risk_customers=high_risk_customers,
        critical_alerts=critical_alerts,
        low_stock_count=low_stock,
        dead_stock_count=dead_stock_count,
        expiring_soon_count=expiring_soon,
        weekly_sales_chart=weekly_chart,
        top_selling_products=top_products,
        payment_split=payment_split,
        recent_transactions=recent_transactions,
    )
