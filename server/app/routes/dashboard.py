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
from app.auth import get_active_owner_id

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])


def _distribute_sale_payments(sale: Sale) -> tuple[float, float, float]:
    """Return (cash, upi, udhaar) totals using split payments when recorded."""
    if sale.payments:
        totals = {"cash": 0.0, "upi": 0.0, "udhaar": 0.0}
        for payment in sale.payments:
            key = (payment.mode or "").lower()
            if key in totals:
                totals[key] += float(payment.amount or 0.0)
        return round(totals["cash"], 2), round(totals["upi"], 2), round(totals["udhaar"], 2)

    mode = (sale.payment_mode or "cash").lower()
    amount = round(float(sale.total_amount or 0.0), 2)
    return (
        amount if mode == "cash" else 0.0,
        amount if mode == "upi" else 0.0,
        amount if mode == "udhaar" else 0.0,
    )


@router.get("/stats", response_model=DashboardStats)
def get_dashboard_metrics(
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    now = utcnow_naive()
    today_start = datetime(now.year, now.month, now.day)

    # 1. Today's sales & payment breakdown (exclude returned invoices from revenue)
    all_sales = db.query(Sale).filter(Sale.owner_id == owner_id).order_by(Sale.created_at.desc()).all()
    active_sales = [s for s in all_sales if not s.is_returned]
    today_sales_objs = [s for s in active_sales if s.created_at and s.created_at >= today_start]

    today_sales_total = sum(s.total_amount for s in today_sales_objs)
    today_orders_count = len(today_sales_objs)
    today_cash = today_upi = today_udhaar = 0.0
    for s in today_sales_objs:
        c_amt, u_amt, ud_amt = _distribute_sale_payments(s)
        today_cash += c_amt
        today_upi += u_amt
        today_udhaar += ud_amt

    # 2. Pending Udhaar & high-risk customers
    customers = db.query(Customer).filter(Customer.owner_id == owner_id).all()
    pending_udhaar = sum(c.pending_amount for c in customers)
    high_risk_customers = sum(
        1 for c in customers if c.trust_tier == "High Risk" or c.risk_score >= 75
    )

    # 3. Critical Alerts
    critical_alerts = db.query(Insight).filter(
        Insight.owner_id == owner_id,
        Insight.severity == "critical",
        Insight.action_taken == False,
    ).count()

    # 4. Inventory counts
    products = db.query(Product).filter(Product.owner_id == owner_id).all()
    low_stock = sum(1 for p in products if 0 < p.stock <= p.min_stock)
    today_d = date.today()
    expiring_soon = sum(
        1
        for p in products
        if p.stock > 0 and p.expiry_date and (p.expiry_date - today_d).days <= 15
    )
    dead_stock_count = len(get_dead_stock_products(db, products=products, now=now, owner_id=owner_id))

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

    for s in active_sales:
        if s.created_at:
            s_date = s.created_at.date()
            if s_date in day_buckets:
                b = day_buckets[s_date]
                b["revenue"] = round(b["revenue"] + s.total_amount, 2)
                b["sales"] += 1
                c_amt, u_amt, ud_amt = _distribute_sale_payments(s)
                b["cash"] = round(b["cash"] + c_amt, 2)
                b["upi"] = round(b["upi"] + u_amt, 2)
                b["udhaar"] = round(b["udhaar"] + ud_amt, 2)

    weekly_chart = list(day_buckets.values())

    # 6. Payment split across all active sales
    total_cash = total_upi = total_udhaar = 0.0
    for s in active_sales:
        c_amt, u_amt, ud_amt = _distribute_sale_payments(s)
        total_cash += c_amt
        total_upi += u_amt
        total_udhaar += ud_amt
    payment_split = [
        {"name": "Cash", "value": round(total_cash, 2)},
        {"name": "UPI", "value": round(total_upi, 2)},
        {"name": "Udhaar", "value": round(total_udhaar, 2)},
    ]

    # 7. Top selling products from active SaleItem records
    prod_totals = defaultdict(lambda: {"sales_count": 0.0, "revenue": 0.0})
    for si in db.query(SaleItem).join(Sale).filter(Sale.owner_id == owner_id, Sale.is_returned == False).all():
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
            "is_returned": bool(s.is_returned),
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


@router.get("/sales-forecast")
def get_sales_forecast(
    days: int = 7,
    db: Session = Depends(get_db),
    owner_id: int = Depends(get_active_owner_id),
):
    """Forecast near-term product demand from the owner's recorded sales.

    The forecast is deliberately transparent: a weighted daily average gives
    recent demand more influence than the preceding three weeks. Products
    without enough history are returned as ``insufficient_data`` instead of
    fabricated predictions.
    """
    days = max(1, min(days, 30))
    now = utcnow_naive()
    today = now.date()
    history_start = today - timedelta(days=28)
    products = db.query(Product).filter(Product.owner_id == owner_id).all()
    daily_qty = defaultdict(lambda: defaultdict(float))
    daily_revenue = defaultdict(float)

    rows = (
        db.query(SaleItem, Sale.created_at)
        .join(Sale)
        .filter(
            Sale.owner_id == owner_id,
            Sale.is_returned == False,
            Sale.created_at >= datetime.combine(history_start, datetime.min.time()),
        )
        .all()
    )
    for item, created_at in rows:
        if not created_at:
            continue
        sale_day = created_at.date()
        product_key = item.product_id or item.product_name.strip().lower()
        daily_qty[product_key][sale_day] += float(item.quantity or 0)
        daily_revenue[sale_day] += float(item.subtotal or 0)

    predictions = []
    for product in products:
        values = daily_qty.get(product.id, {})
        active_days = len(values)
        recent_total = sum(values.get(today - timedelta(days=offset), 0.0) for offset in range(7))
        prior_total = sum(values.get(today - timedelta(days=offset), 0.0) for offset in range(7, 28))
        recent_average = recent_total / 7
        prior_average = prior_total / 21
        average_daily = round((recent_average * 0.7) + (prior_average * 0.3), 2)
        if active_days < 3:
            predictions.append({
                "product_id": product.id,
                "product_name": product.name,
                "unit": product.unit,
                "status": "insufficient_data",
                "data_days": active_days,
                "forecast_quantity": None,
                "recommended_reorder": 0,
            })
            continue
        forecast_quantity = round(average_daily * days, 1)
        stock_cover_days = round(float(product.stock) / average_daily, 1) if average_daily else None
        reorder_point = average_daily * (days + 3)
        recommended_reorder = max(0, int(round(reorder_point - float(product.stock))))
        predictions.append({
            "product_id": product.id,
            "product_name": product.name,
            "unit": product.unit,
            "status": "ready",
            "data_days": active_days,
            "average_daily_quantity": average_daily,
            "forecast_quantity": forecast_quantity,
            "stock_on_hand": round(float(product.stock), 2),
            "stock_cover_days": stock_cover_days,
            "recommended_reorder": recommended_reorder,
        })

    revenue_recent = sum(daily_revenue.get(today - timedelta(days=offset), 0.0) for offset in range(7)) / 7
    revenue_prior = sum(daily_revenue.get(today - timedelta(days=offset), 0.0) for offset in range(7, 28)) / 21
    predicted_daily_revenue = round((revenue_recent * 0.7) + (revenue_prior * 0.3), 2)
    return {
        "method": "weighted_28_day_daily_average",
        "horizon_days": days,
        "predicted_revenue": round(predicted_daily_revenue * days, 2),
        "history_days": 28,
        "predictions": sorted(
            predictions,
            key=lambda prediction: prediction.get("forecast_quantity") or 0,
            reverse=True,
        )[:10],
    }
