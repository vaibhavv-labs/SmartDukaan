"""
KiranaMind AI — Proactive Intelligence Engine
The core business brain: Expiry Risk Ranking, Dead Stock Detection,
Cash-Flow Forecasting, Smart Reorder Suggestions, and Udhaar Risk Scoring.
"""

from datetime import datetime, date, timedelta, timezone
from typing import List, Optional
from sqlalchemy.orm import Session
from app.models import Product, Customer, Sale, SaleItem, Supplier, Insight


def utcnow_naive() -> datetime:
    """Return current UTC datetime as naive datetime matching SQLite storage."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def recalculate_customer_risk(customer: Customer, now: Optional[datetime] = None) -> float:
    """
    Recomputes risk_score (0-100) and trust_tier consistently across all routes.
    """
    now = now or utcnow_naive()
    pending = max(0.0, float(customer.pending_amount or 0.0))

    if pending <= 0.0:
        customer.risk_score = 0.0
        customer.trust_tier = "Platinum"
        return 0.0

    limit = float(customer.credit_limit or 5000.0)
    limit_ratio = (pending / limit) if limit > 0 else 1.0

    if customer.last_payment_date:
        days_since_payment = max(0, (now - customer.last_payment_date).days)
    elif customer.created_at:
        days_since_payment = max(0, (now - customer.created_at).days)
    else:
        days_since_payment = 30

    score = min(100.0, round((limit_ratio * 55.0) + min(days_since_payment, 45), 1))
    customer.risk_score = score

    if score >= 75.0:
        customer.trust_tier = "High Risk"
    elif score >= 50.0:
        customer.trust_tier = "Moderate"
    elif score >= 25.0:
        customer.trust_tier = "Good"
    else:
        customer.trust_tier = "Platinum"

    return score


def get_dead_stock_products(
    db: Session,
    products: Optional[List[Product]] = None,
    now: Optional[datetime] = None,
    threshold_days: int = 20,
    owner_id: Optional[int] = None,
) -> List[dict]:
    """Identify slow-moving items with stock > 10 and 0 sales in threshold_days."""
    now = now or utcnow_naive()
    if products is None:
        products = db.query(Product).all()

    cutoff = now - timedelta(days=threshold_days)
    sales_query = (
        db.query(SaleItem.product_name)
        .join(Sale)
        .filter(Sale.created_at >= cutoff, Sale.is_returned == False)
    )
    if owner_id is not None:
        sales_query = sales_query.filter(Sale.owner_id == owner_id)
    recent_sold_names = {row[0] for row in sales_query.distinct().all()}

    dead_stock_items = []
    for p in products:
        if p.stock > 10:
            has_recent_sale = p.name in recent_sold_names or (
                p.last_sold_date is not None and p.last_sold_date >= cutoff
            )
            if not has_recent_sale:
                capital_locked = round(p.stock * p.cost_price, 2)
                dead_stock_items.append({"product": p, "capital": capital_locked})

    dead_stock_items.sort(key=lambda x: x["capital"], reverse=True)
    return dead_stock_items


def run_intelligence_engine(db: Session, owner_id: Optional[int] = None) -> List[Insight]:
    """
    Runs all proactive analysis algorithms across products, sales, and customers.
    Stores and refreshes actionable insights in the database.
    """
    # Keep removal and replacement in one transaction. If calculation fails,
    # the last valid insight set remains available to the store owner.
    insight_query = db.query(Insight)
    if owner_id is not None:
        insight_query = insight_query.filter(Insight.owner_id == owner_id)
    insight_query.delete(synchronize_session=False)

    generated_insights: List[Insight] = []
    now = utcnow_naive()
    today = date.today()

    # 1. EXPIRY RISK ALERTS (Ranked by capital-at-risk)
    product_query = db.query(Product)
    if owner_id is not None:
        product_query = product_query.filter(Product.owner_id == owner_id)
    products = product_query.all()
    expiring_products = []
    for p in products:
        if p.expiry_date and p.stock > 0:
            days_left = (p.expiry_date - today).days
            if days_left <= 30:
                capital_at_risk = round(p.stock * p.cost_price, 2)
                expiring_products.append({
                    "product": p,
                    "days_left": days_left,
                    "capital": capital_at_risk,
                })

    expiring_products.sort(key=lambda x: x["capital"], reverse=True)

    for item in expiring_products[:4]:
        p = item["product"]
        days = item["days_left"]
        capital = item["capital"]

        if days < 0:
            severity = "critical"
            ago = abs(days)
            title = f"Expired: {p.name} ({ago} day{'s' if ago != 1 else ''} ago)"
            desc = f"{p.stock} {p.unit} already expired {ago} day{'s' if ago != 1 else ''} ago. ₹{capital} capital at risk."
            action = "Remove from active shelf immediately and request distributor return/write-off"
        elif days == 0:
            severity = "critical"
            title = f"Urgent: {p.name} expires today"
            desc = f"{p.stock} {p.unit} expiring today. ₹{capital} capital at risk of total loss."
            action = "Put on 40% flash clearance shelf today"
        elif days <= 5:
            severity = "critical"
            title = f"Urgent: {p.name} expiring in {days} days"
            desc = f"{p.stock} {p.unit} expiring soon. ₹{capital} capital at risk of total loss."
            action = "Put on 30% discount shelf immediately or bundle with high-velocity items"
        else:
            severity = "warning"
            title = f"{p.name} expires in {days} days"
            desc = f"{p.stock} {p.unit} remaining (₹{capital} capital invested). Sell velocity is slow."
            action = "Offer bundle promo: Buy 2 get 10% off"

        insight = Insight(
            owner_id=owner_id,
            type="expiry_risk",
            severity=severity,
            title=title,
            description=desc,
            capital_at_risk=capital,
            recommended_action=action,
            created_at=now,
        )
        db.add(insight)
        generated_insights.append(insight)

    # 2. DEAD STOCK DETECTION (Items unsold for > 20 days with stock > 10)
    dead_stock_items = get_dead_stock_products(db, products=products, now=now, owner_id=owner_id)
    for item in dead_stock_items[:3]:
        p = item["product"]
        capital = item["capital"]
        insight = Insight(
            owner_id=owner_id,
            type="dead_stock",
            severity="warning",
            title=f"Dead Stock: {p.name} has 0 sales in 20+ days",
            description=f"{p.stock} {p.unit} sitting idle in shop. ₹{capital} capital locked without returns.",
            capital_at_risk=capital,
            recommended_action=f"Reduce display space or return {int(p.stock * 0.7)} units to distributor",
            created_at=now,
        )
        db.add(insight)
        generated_insights.append(insight)

    # 3. SMART REORDER SUGGESTIONS (Stock at or below min_stock)
    low_stock = [p for p in products if p.stock <= p.min_stock]
    low_stock.sort(key=lambda p: (p.stock / p.min_stock) if p.min_stock > 0 else p.stock)
    for p in low_stock[:3]:
        reorder_qty = max(20, int(p.min_stock * 3))
        estimated_cost = round(reorder_qty * p.cost_price, 2)
        insight = Insight(
            owner_id=owner_id,
            type="smart_reorder",
            severity="warning" if p.stock > 0 else "critical",
            title=f"Stock Depleted: {p.name} ({p.stock} {p.unit} left)",
            description=f"Current stock is below safety threshold ({p.min_stock} {p.unit}). Estimated stockout in 1-2 days.",
            capital_at_risk=estimated_cost,
            recommended_action=f"Reorder {reorder_qty} {p.unit} from distributor (est. ₹{estimated_cost})",
            created_at=now,
        )
        db.add(insight)
        generated_insights.append(insight)

    # 4. UDHAAR (CREDIT) RISK SCORING
    customer_query = db.query(Customer)
    if owner_id is not None:
        customer_query = customer_query.filter(Customer.owner_id == owner_id)
    customers = customer_query.all()
    high_risk_customers = []
    total_udhaar = 0.0

    for c in customers:
        total_udhaar += c.pending_amount
        recalculate_customer_risk(c, now=now)
        if c.trust_tier == "High Risk":
            high_risk_customers.append(c)

    high_risk_customers.sort(key=lambda c: c.pending_amount, reverse=True)
    for c in high_risk_customers[:3]:
        util_pct = int((c.pending_amount / c.credit_limit) * 100) if c.credit_limit > 0 else 100
        insight = Insight(
            owner_id=owner_id,
            type="udhaar_risk",
            severity="critical",
            title=f"High Udhaar Risk: {c.name} (₹{c.pending_amount:,.0f})",
            description=f"Pending balance is {util_pct}% of limit. Risk score: {c.risk_score}/100.",
            capital_at_risk=c.pending_amount,
            recommended_action="Send WhatsApp payment reminder link or pause new credit",
            created_at=now,
        )
        db.add(insight)
        generated_insights.append(insight)

    # 5. CASH-FLOW FORECASTING (using real recorded supplier pending dues)
    supplier_query = db.query(Supplier)
    if owner_id is not None:
        supplier_query = supplier_query.filter(Supplier.owner_id == owner_id)
    upcoming_supplier_dues = round(
        sum(max(0.0, float(s.pending_amount or 0.0)) for s in supplier_query.all()),
        2,
    )
    projected_recovery = total_udhaar * 0.45
    if upcoming_supplier_dues > 0 and projected_recovery < upcoming_supplier_dues:
        shortfall = round(upcoming_supplier_dues - projected_recovery, 2)
        insight = Insight(
            owner_id=owner_id,
            type="cashflow_forecast",
            severity="info",
            title=f"Weekly Cash-Flow Alert: ₹{shortfall:,.0f} projected shortfall",
            description=f"Pending supplier dues are ₹{upcoming_supplier_dues:,.0f}, while projected Udhaar recovery is ₹{round(projected_recovery, 2):,.0f}.",
            capital_at_risk=shortfall,
            recommended_action="Target top overdue customer collections today to cover wholesaler dues",
            created_at=now,
        )
        db.add(insight)
        generated_insights.append(insight)

    db.commit()
    return generated_insights
