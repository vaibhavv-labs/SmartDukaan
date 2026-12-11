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
    """Create tables and add columns required by the multi-owner upgrade."""
    Base.metadata.create_all(bind=engine)
    if "sqlite" in settings.database_url:
        with engine.begin() as conn:
            user_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(users)"))}
            for name, definition in (("gstin", "VARCHAR(30) DEFAULT ''"), ("role", "VARCHAR(20) NOT NULL DEFAULT 'owner'")):
                if name not in user_cols:
                    conn.execute(text(f"ALTER TABLE users ADD COLUMN {name} {definition}"))
            for table in ("products", "customers", "sales", "insights", "bill_scans"):
                cols = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))}
                if "owner_id" not in cols:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN owner_id INTEGER"))
            sale_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(sales)"))}
            for name, definition in (
                ("subtotal_amount", "FLOAT NOT NULL DEFAULT 0"),
                ("discount_amount", "FLOAT NOT NULL DEFAULT 0"),
                ("round_off_amount", "FLOAT NOT NULL DEFAULT 0"),
            ):
                if name not in sale_cols:
                    conn.execute(text(f"ALTER TABLE sales ADD COLUMN {name} {definition}"))
            for name, definition in (("is_returned", "BOOLEAN NOT NULL DEFAULT 0"), ("returned_at", "DATETIME")):
                if name not in sale_cols:
                    conn.execute(text(f"ALTER TABLE sales ADD COLUMN {name} {definition}"))
