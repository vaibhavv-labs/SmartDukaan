"""
KiranaMind AI — Database Seeder Script
Populates the SQLite database with realistic Kirana store inventory, customers,
transactions, sales history, and default admin user.
"""

from datetime import datetime, date, timedelta, timezone
from app.database import SessionLocal, create_tables, engine, Base
from app.models import User, Product, Customer, KhataTransaction, Sale, SaleItem
from app.auth import get_password_hash
from app.services.intelligence import run_intelligence_engine


def utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def seed_database():
    print("[INIT] Re-creating database tables...")
    Base.metadata.drop_all(bind=engine)
    create_tables()

    db = SessionLocal()
    now = utcnow_naive()
    today = date.today()

    try:
        # 1. Seed Platform Admin & Shop Owners
        print("[USER] Creating admin and shop owner accounts...")
        admin = User(
            username="admin",
            email="admin@kiranamind.ai",
            hashed_password=get_password_hash("admin123"),
            full_name="Platform Admin",
            store_name="SmartDukaan Central Admin",
            phone="9000000000",
            address="HQ, New Delhi",
            upi_id="",
            gstin="",
            role="admin",
            created_at=now - timedelta(days=120),
        )
        owner_rajesh = User(
            username="rajesh",
            email="rajesh@kiranamind.ai",
            hashed_password=get_password_hash("owner123"),
            full_name="Rajesh Sharma",
            store_name="Sharma General Store",
            phone="9876543210",
            address="Shop #4, Main Market, Delhi",
            upi_id="rajesh.sharma@okhdfcbank",
            gstin="07AABCS1429B1Z5",
            role="owner",
            created_at=now - timedelta(days=90),
        )
        db.add_all([admin, owner_rajesh])
        db.flush()

        # 2. Seed Products (relative dates so expiry & dead-stock alerts stay accurate)
        print("[INVENTORY] Seeding inventory products...")
        products_data = [
            {"name": "Parle-G Biscuit", "category": "Biscuits", "stock": 45, "cost_price": 5.0, "sell_price": 10.0, "unit": "pkt", "expiry_date": today + timedelta(days=90), "min_stock": 20, "last_sold_date": now - timedelta(hours=3)},
            {"name": "Kurkure Masala Munch", "category": "Snacks", "stock": 32, "cost_price": 8.0, "sell_price": 10.0, "unit": "pkt", "expiry_date": today + timedelta(days=120), "min_stock": 15, "last_sold_date": now - timedelta(days=1)},
            {"name": "Amul Butter (100g)", "category": "Dairy", "stock": 8, "cost_price": 52.0, "sell_price": 57.0, "unit": "pkt", "expiry_date": today + timedelta(days=6), "min_stock": 5, "last_sold_date": now - timedelta(days=1)},
            {"name": "Tata Salt (1kg)", "category": "Grocery", "stock": 18, "cost_price": 22.0, "sell_price": 28.0, "unit": "pkt", "expiry_date": today + timedelta(days=400), "min_stock": 10, "last_sold_date": now - timedelta(hours=5)},
            {"name": "Surf Excel (500g)", "category": "Detergent", "stock": 12, "cost_price": 95.0, "sell_price": 120.0, "unit": "pkt", "expiry_date": today + timedelta(days=365), "min_stock": 5, "last_sold_date": now - timedelta(days=2)},
            {"name": "Maggi Noodles", "category": "Instant Food", "stock": 60, "cost_price": 12.0, "sell_price": 14.0, "unit": "pkt", "expiry_date": today + timedelta(days=150), "min_stock": 25, "last_sold_date": now - timedelta(hours=2)},
            {"name": "Vim Bar", "category": "Cleaning", "stock": 25, "cost_price": 10.0, "sell_price": 15.0, "unit": "pcs", "expiry_date": today + timedelta(days=500), "min_stock": 10, "last_sold_date": now - timedelta(days=38)},
            {"name": "Amul Milk (500ml)", "category": "Dairy", "stock": 20, "cost_price": 27.0, "sell_price": 30.0, "unit": "pkt", "expiry_date": today + timedelta(days=2), "min_stock": 15, "last_sold_date": now - timedelta(days=2)},
            {"name": "Britannia Bread", "category": "Bakery", "stock": 6, "cost_price": 35.0, "sell_price": 45.0, "unit": "pkt", "expiry_date": today + timedelta(days=3), "min_stock": 5, "last_sold_date": now - timedelta(hours=6)},
            {"name": "Red Label Tea (250g)", "category": "Beverages", "stock": 14, "cost_price": 105.0, "sell_price": 130.0, "unit": "pkt", "expiry_date": today + timedelta(days=240), "min_stock": 5, "last_sold_date": now - timedelta(days=2)},
            {"name": "Fortune Oil (1L)", "category": "Grocery", "stock": 7, "cost_price": 140.0, "sell_price": 170.0, "unit": "bottle", "expiry_date": today + timedelta(days=180), "min_stock": 4, "last_sold_date": now - timedelta(days=1)},
            {"name": "Colgate MaxFresh", "category": "Personal Care", "stock": 15, "cost_price": 55.0, "sell_price": 72.0, "unit": "pcs", "expiry_date": today + timedelta(days=320), "min_stock": 5, "last_sold_date": now - timedelta(days=3)},
            {"name": "Haldiram Namkeen (200g)", "category": "Snacks", "stock": 20, "cost_price": 40.0, "sell_price": 50.0, "unit": "pkt", "expiry_date": today + timedelta(days=75), "min_stock": 8, "last_sold_date": now - timedelta(days=4)},
            {"name": "Clinic Plus Shampoo", "category": "Personal Care", "stock": 30, "cost_price": 3.0, "sell_price": 5.0, "unit": "pcs", "expiry_date": today + timedelta(days=450), "min_stock": 20, "last_sold_date": now - timedelta(days=5)},
            {"name": "Ghee (Patanjali 500g)", "category": "Dairy", "stock": 4, "cost_price": 250.0, "sell_price": 295.0, "unit": "pcs", "expiry_date": today + timedelta(days=140), "min_stock": 5, "last_sold_date": now - timedelta(days=3)},
            {"name": "Good Day Cashew", "category": "Biscuits", "stock": 22, "cost_price": 18.0, "sell_price": 25.0, "unit": "pkt", "expiry_date": today + timedelta(days=160), "min_stock": 10, "last_sold_date": now - timedelta(days=2)},
            {"name": "Lifebuoy Soap", "category": "Personal Care", "stock": 18, "cost_price": 28.0, "sell_price": 38.0, "unit": "pcs", "expiry_date": today + timedelta(days=520), "min_stock": 8, "last_sold_date": now - timedelta(days=4)},
            {"name": "Aashirvaad Atta (5kg)", "category": "Grocery", "stock": 3, "cost_price": 250.0, "sell_price": 310.0, "unit": "pcs", "expiry_date": today + timedelta(days=85), "min_stock": 4, "last_sold_date": now - timedelta(hours=8)},
            {"name": "Pen (Cello)", "category": "Stationery", "stock": 50, "cost_price": 5.0, "sell_price": 10.0, "unit": "pcs", "expiry_date": None, "min_stock": 20, "last_sold_date": now - timedelta(days=6)},
            {"name": "Notebook (200 pages)", "category": "Stationery", "stock": 15, "cost_price": 30.0, "sell_price": 45.0, "unit": "pcs", "expiry_date": None, "min_stock": 5, "last_sold_date": now - timedelta(days=32)},
            {"name": "Thums Up (750ml)", "category": "Beverages", "stock": 24, "cost_price": 32.0, "sell_price": 40.0, "unit": "bottle", "expiry_date": today + timedelta(days=110), "min_stock": 10, "last_sold_date": now - timedelta(days=1)},
            {"name": "Lays Classic Salted", "category": "Snacks", "stock": 28, "cost_price": 8.0, "sell_price": 10.0, "unit": "pkt", "expiry_date": today + timedelta(days=95), "min_stock": 12, "last_sold_date": now - timedelta(days=3)},
            {"name": "Sugar (1kg)", "category": "Grocery", "stock": 10, "cost_price": 42.0, "sell_price": 50.0, "unit": "pkt", "expiry_date": today + timedelta(days=365), "min_stock": 8, "last_sold_date": now - timedelta(days=1)},
            {"name": "Hajmola Candy", "category": "Confectionery", "stock": 40, "cost_price": 1.0, "sell_price": 2.0, "unit": "pcs", "expiry_date": today + timedelta(days=200), "min_stock": 20, "last_sold_date": now - timedelta(days=5)},
            {"name": "Dove Shampoo (180ml)", "category": "Personal Care", "stock": 6, "cost_price": 130.0, "sell_price": 165.0, "unit": "bottle", "expiry_date": today + timedelta(days=400), "min_stock": 3, "last_sold_date": now - timedelta(days=4)},
            {"name": "Dettol Soap", "category": "Personal Care", "stock": 35, "cost_price": 30.0, "sell_price": 42.0, "unit": "pcs", "expiry_date": today + timedelta(days=480), "min_stock": 10, "last_sold_date": now - timedelta(days=42)},
            {"name": "Nescafe Sachet", "category": "Beverages", "stock": 50, "cost_price": 2.0, "sell_price": 4.0, "unit": "pcs", "expiry_date": today + timedelta(days=270), "min_stock": 25, "last_sold_date": now - timedelta(days=2)},
            {"name": "Cadbury Dairy Milk", "category": "Confectionery", "stock": 18, "cost_price": 18.0, "sell_price": 25.0, "unit": "pcs", "expiry_date": today + timedelta(days=12), "min_stock": 10, "last_sold_date": now - timedelta(days=1)},
            {"name": "Harpic (500ml)", "category": "Cleaning", "stock": 8, "cost_price": 72.0, "sell_price": 95.0, "unit": "bottle", "expiry_date": today + timedelta(days=500), "min_stock": 3, "last_sold_date": now - timedelta(days=7)},
            {"name": "Parachute Coconut Oil (200ml)", "category": "Personal Care", "stock": 10, "cost_price": 85.0, "sell_price": 110.0, "unit": "bottle", "expiry_date": today + timedelta(days=330), "min_stock": 4, "last_sold_date": now - timedelta(days=4)},
        ]

        product_map = {}
        for p in products_data:
            prod = Product(**p, owner_id=owner_rajesh.id, created_at=now - timedelta(days=45), updated_at=now)
            db.add(prod)
            product_map[p["name"]] = prod
        db.flush()

        # 3. Seed Customers with realistic payment history
        print("[CUSTOMERS] Seeding customers...")
        customers_data = [
            {"name": "Rahul Sharma", "phone": "9876543210", "pending_amount": 850.0, "days_ago": 5},
            {"name": "Sunita Devi", "phone": "9812345678", "pending_amount": 1200.0, "days_ago": 13},
            {"name": "Ramesh Kaka", "phone": "9998765432", "pending_amount": 3200.0, "days_ago": 42},
            {"name": "Priya Patel", "phone": "9887654321", "pending_amount": 450.0, "days_ago": 3},
            {"name": "Vikram Singh", "phone": "9776543210", "pending_amount": 2800.0, "days_ago": 45},
            {"name": "Anjali Gupta", "phone": "9665432109", "pending_amount": 600.0, "days_ago": 2},
            {"name": "Deepak Yadav", "phone": "9554321098", "pending_amount": 1800.0, "days_ago": 32},
            {"name": "Meena Kumari", "phone": "9443210987", "pending_amount": 200.0, "days_ago": 4},
            {"name": "Ajay Thakur", "phone": "9332109876", "pending_amount": 4500.0, "days_ago": 40},
            {"name": "Kavita Joshi", "phone": "9221098765", "pending_amount": 950.0, "days_ago": 18},
            {"name": "Raju Chaiwala", "phone": "9110987654", "pending_amount": 5200.0, "days_ago": 45},
            {"name": "Shalini Mishra", "phone": "9009876543", "pending_amount": 350.0, "days_ago": 2},
            {"name": "Manoj Kumar", "phone": "9898765432", "pending_amount": 1500.0, "days_ago": 35},
            {"name": "Pooja Rawat", "phone": "9787654321", "pending_amount": 750.0, "days_ago": 6},
            {"name": "Suresh Bhai", "phone": "9676543210", "pending_amount": 2100.0, "days_ago": 38},
        ]

        customer_objs = []
        customer_map = {}
        for c in customers_data:
            cust = Customer(
                owner_id=owner_rajesh.id,
                name=c["name"],
                phone=c["phone"],
                pending_amount=c["pending_amount"],
                credit_limit=5000.0,
                last_payment_date=now - timedelta(days=c["days_ago"]),
                created_at=now - timedelta(days=60),
            )
            db.add(cust)
            customer_objs.append(cust)
            customer_map[c["name"]] = cust

        db.commit()

        # 4. Seed Khata Transactions
        print("[LEDGER] Seeding ledger transactions...")
        for c in customer_objs[:6]:
            tx1 = KhataTransaction(
                customer_id=c.id,
                type="GIVEN",
                amount=c.pending_amount + 300.0,
                balance_after=c.pending_amount + 300.0,
                note="Monthly grocery purchase",
                payment_mode="Udhaar",
                date=now - timedelta(days=20),
            )
            tx2 = KhataTransaction(
                customer_id=c.id,
                type="RECEIVED",
                amount=300.0,
                balance_after=c.pending_amount,
                note="UPI payment received",
                payment_mode="UPI",
                date=c.last_payment_date or (now - timedelta(days=5)),
            )
            db.add_all([tx1, tx2])

        # 5. Seed Sales History across the last 7 days (including today!)
        print("[SALES] Seeding recent sales bills...")
        today_base = datetime(now.year, now.month, now.day, 9, 0, 0)
        if today_base > now:
            today_base = now - timedelta(hours=1)

        recent_sales_data = [
            # Today's sales
            {"inv": f"INV-{today.strftime('%Y%m%d')}-1021", "cust": "Walk-in Customer", "total": 128.0, "mode": "Cash", "ts": now - timedelta(minutes=25), "items": [("Parle-G Biscuit", 2, 10.0), ("Kurkure Masala Munch", 1, 10.0), ("Tata Salt (1kg)", 1, 28.0), ("Maggi Noodles", 5, 14.0)]},
            {"inv": f"INV-{today.strftime('%Y%m%d')}-1022", "cust": "Rahul Sharma", "total": 350.0, "mode": "Udhaar", "ts": now - timedelta(minutes=55), "items": [("Aashirvaad Atta (5kg)", 1, 310.0), ("Thums Up (750ml)", 1, 40.0)]},
            {"inv": f"INV-{today.strftime('%Y%m%d')}-1023", "cust": "Sunita Devi", "total": 284.0, "mode": "UPI", "ts": now - timedelta(hours=2), "items": [("Amul Butter (100g)", 2, 57.0), ("Fortune Oil (1L)", 1, 170.0)]},
            {"inv": f"INV-{today.strftime('%Y%m%d')}-1024", "cust": "Walk-in Customer", "total": 45.0, "mode": "Cash", "ts": now - timedelta(hours=3), "items": [("Britannia Bread", 1, 45.0)]},
            # Past 6 days for realistic weekly chart
            {"inv": f"INV-{(today - timedelta(days=1)).strftime('%Y%m%d')}-2001", "cust": "Pooja Rawat", "total": 565.0, "mode": "UPI", "ts": now - timedelta(days=1, hours=2), "items": [("Red Label Tea (250g)", 2, 130.0), ("Ghee (Patanjali 500g)", 1, 295.0), ("Parle-G Biscuit", 1, 10.0)]},
            {"inv": f"INV-{(today - timedelta(days=1)).strftime('%Y%m%d')}-2002", "cust": "Walk-in Customer", "total": 290.0, "mode": "Cash", "ts": now - timedelta(days=1, hours=5), "items": [("Surf Excel (500g)", 2, 120.0), ("Haldiram Namkeen (200g)", 1, 50.0)]},
            {"inv": f"INV-{(today - timedelta(days=2)).strftime('%Y%m%d')}-2003", "cust": "Anjali Gupta", "total": 480.0, "mode": "UPI", "ts": now - timedelta(days=2, hours=3), "items": [("Fortune Oil (1L)", 2, 170.0), ("Maggi Noodles", 10, 14.0)]},
            {"inv": f"INV-{(today - timedelta(days=3)).strftime('%Y%m%d')}-2004", "cust": "Ramesh Kaka", "total": 620.0, "mode": "Udhaar", "ts": now - timedelta(days=3, hours=4), "items": [("Aashirvaad Atta (5kg)", 2, 310.0)]},
            {"inv": f"INV-{(today - timedelta(days=4)).strftime('%Y%m%d')}-2005", "cust": "Walk-in Customer", "total": 330.0, "mode": "Cash", "ts": now - timedelta(days=4, hours=2), "items": [("Colgate MaxFresh", 2, 72.0), ("Good Day Cashew", 4, 25.0), ("Tata Salt (1kg)", 3, 28.0)]},
            {"inv": f"INV-{(today - timedelta(days=5)).strftime('%Y%m%d')}-2006", "cust": "Deepak Yadav", "total": 410.0, "mode": "Cash", "ts": now - timedelta(days=5, hours=3), "items": [("Red Label Tea (250g)", 2, 130.0), ("Sugar (1kg)", 3, 50.0)]},
            {"inv": f"INV-{(today - timedelta(days=6)).strftime('%Y%m%d')}-2007", "cust": "Walk-in Customer", "total": 385.0, "mode": "UPI", "ts": now - timedelta(days=6, hours=4), "items": [("Dove Shampoo (180ml)", 1, 165.0), ("Parachute Coconut Oil (200ml)", 2, 110.0)]},
        ]

        for s in recent_sales_data:
            cust_obj = customer_map.get(s["cust"])
            sale = Sale(
                owner_id=owner_rajesh.id,
                invoice_no=s["inv"],
                customer_id=cust_obj.id if cust_obj else None,
                customer_name=s["cust"],
                total_amount=s["total"],
                payment_mode=s["mode"],
                items_count=len(s["items"]),
                created_at=s["ts"],
            )
            db.add(sale)
            db.flush()

            for item_name, qty, price in s["items"]:
                prod_obj = product_map.get(item_name)
                s_item = SaleItem(
                    sale_id=sale.id,
                    product_id=prod_obj.id if prod_obj else None,
                    product_name=item_name,
                    quantity=qty,
                    unit=prod_obj.unit if prod_obj else "pcs",
                    unit_price=price,
                    subtotal=qty * price,
                )
                db.add(s_item)

        db.commit()

        # 6. Run Initial Intelligence Pass (also sets accurate customer risk scores & tiers!)
        print("[AI] Running Proactive Intelligence Engine...")
        insights = run_intelligence_engine(db, owner_id=owner_rajesh.id)
        print(f"[OK] Generated {len(insights)} proactive business insights!")

        print("[SUCCESS] Database seeded successfully!")

    except Exception as e:
        db.rollback()
        print(f"[ERROR] Error seeding database: {e}")
        raise e
    finally:
        db.close()


if __name__ == "__main__":
    seed_database()
