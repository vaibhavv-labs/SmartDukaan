"""
KiranaMind AI — FastAPI Application Entrypoint
Multi-Modal Proactive AI Store Assistant Backend.
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import get_settings
from app.database import create_tables, SessionLocal
from app.routes import auth, inventory, sales, khata, insights, ai, dashboard
from app.services.intelligence import run_intelligence_engine

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Ensure database tables exist and run initial intelligence analysis on startup."""
    create_tables()
    db = SessionLocal()
    try:
        run_intelligence_engine(db)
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
