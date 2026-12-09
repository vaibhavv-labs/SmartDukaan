"""
KiranaMind AI — Database Connection
SQLAlchemy async engine with SQLite via aiosqlite.
"""

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, DeclarativeBase
from app.config import get_settings

settings = get_settings()

# SQLite needs check_same_thread=False for FastAPI
connect_args = {"check_same_thread": False} if "sqlite" in settings.database_url else {}

engine = create_engine(
    settings.database_url,
    connect_args=connect_args,
    echo=False,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db():
    """Dependency that provides a database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def create_tables():
    """Create all tables defined in models and apply lightweight column migrations."""
    Base.metadata.create_all(bind=engine)
    if "sqlite" in settings.database_url:
        with engine.begin() as conn:
            user_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()}
            if "gstin" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN gstin VARCHAR(30) DEFAULT ''"))
            if "role" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'owner'"))

            for tbl in ("products", "customers", "sales", "insights", "bill_scans"):
                cols = {row[1] for row in conn.execute(text(f"PRAGMA table_info({tbl})")).fetchall()}
                if "owner_id" not in cols:
                    conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN owner_id INTEGER"))
