"""
KiranaMind AI — FastAPI Application Entrypoint
Multi-Modal Proactive AI Store Assistant Backend.
"""

from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import get_settings
from app.database import create_tables, SessionLocal
from app.models import User, Product, Customer, Sale, Insight, BillScanRecord
from app.routes import auth, admin, inventory, sales, khata, insights, ai, dashboard, purchases, expenses, backup, demo_integrations
from app.services.intelligence import run_intelligence_engine
from app.auth import require_current_user, get_password_hash

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Ensure database tables exist and run initial intelligence analysis on startup."""
    settings.validate_for_startup()
    create_tables()
    db = SessionLocal()
    try:
        owners = db.query(User).filter(User.role == "owner").order_by(User.id.asc()).all()
        if owners:
            first_owner = owners[0]
            for model in (Product, Customer, Sale, Insight, BillScanRecord):
                db.query(model).filter(model.owner_id.is_(None)).update({"owner_id": first_owner.id})
        if settings.initial_admin_username and settings.initial_admin_email and settings.initial_admin_password:
            admin = db.query(User).filter(User.username == settings.initial_admin_username).first()
            if not admin:
                db.add(User(
                    username=settings.initial_admin_username,
                    email=settings.initial_admin_email.lower(),
                    hashed_password=get_password_hash(settings.initial_admin_password),
                    full_name="Platform Admin",
                    store_name="SmartDukaan Admin",
                    role="admin",
                ))
        db.commit()
        for owner in owners:
            run_intelligence_engine(db, owner_id=owner.id)
    except Exception as e:
        print(f"Initial intelligence run notice: {e}")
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
protected_dependencies = [Depends(require_current_user)]
app.include_router(inventory.router, dependencies=protected_dependencies)
app.include_router(sales.router, dependencies=protected_dependencies)
app.include_router(purchases.router, dependencies=protected_dependencies)
app.include_router(expenses.router, dependencies=protected_dependencies)
app.include_router(backup.router, dependencies=protected_dependencies)
app.include_router(demo_integrations.router, dependencies=protected_dependencies)
app.include_router(khata.router, dependencies=protected_dependencies)
app.include_router(insights.router, dependencies=protected_dependencies)
app.include_router(ai.router, dependencies=protected_dependencies)
app.include_router(dashboard.router, dependencies=protected_dependencies)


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
