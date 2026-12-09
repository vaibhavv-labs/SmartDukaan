"""
KiranaMind AI — FastAPI Application Entrypoint
Multi-Modal Proactive AI Store Assistant Backend.
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import get_settings
from app.database import create_tables, SessionLocal
from app.models import User, Product, Customer, Sale, Insight, BillScanRecord
from app.auth import get_password_hash
from app.routes import auth, admin, inventory, sales, khata, insights, ai, dashboard
from app.services.intelligence import run_intelligence_engine

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Ensure database tables, default admin/owner accounts, and initial insights exist."""
    create_tables()
    db = SessionLocal()
    try:
        legacy_owner = db.query(User).filter(
            User.username == "admin",
            User.store_name == "Sharma General Store",
        ).first()
        if legacy_owner:
            legacy_owner.username = "rajesh"
            legacy_owner.role = "owner"
            legacy_owner.hashed_password = get_password_hash("owner123")
            if not legacy_owner.gstin:
                legacy_owner.gstin = "07AABCS1429B1Z5"
            db.flush()

        admin_user = db.query(User).filter(User.username == "admin").first()
        if not admin_user:
            admin_user = User(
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
            )
            db.add(admin_user)
            db.flush()

        owners = db.query(User).filter(User.role == "owner").order_by(User.id.asc()).all()
        if owners:
            first_owner = owners[0]
            for model in (Product, Customer, Sale, Insight, BillScanRecord):
                db.query(model).filter(model.owner_id == None).update({"owner_id": first_owner.id})
        db.commit()

        for owner in owners:
            run_intelligence_engine(db, owner_id=owner.id)
    except Exception as e:
        print(f"Initial startup notice: {e}")
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Multi-Modal Proactive AI Store Assistant for Kirana Stores (Final Year Project)",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Enable CORS for frontend Vite dev server (localhost / 127.0.0.1)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API routers under /api/v1
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(inventory.router)
app.include_router(sales.router)
app.include_router(khata.router)
app.include_router(insights.router)
app.include_router(ai.router)
app.include_router(dashboard.router)


@app.get("/")
def root():
    return {
        "app": settings.app_name,
        "status": "online",
        "version": "1.0.0",
        "docs": "/docs",
    }


@app.get("/api/v1/health")
def health_check():
    return {"status": "healthy", "env": settings.app_env}
