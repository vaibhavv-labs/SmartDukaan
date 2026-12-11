"""End-to-end smoke tests for the public FastAPI contract.

The suite uses a temporary SQLite database, so it never changes the local
development database or seeded demo records.
"""

from datetime import datetime, timedelta, timezone
import os
import tempfile
import unittest
from unittest.mock import Mock, patch

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi.testclient import TestClient
from jose import jwt as jose_jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.config import Settings, get_settings
from app.main import app
from app.models import (
    User,
    Product,
    Customer,
    Sale,
    SalePayment,
    Supplier,
    Purchase,
    PurchaseItem,
    Expense,
    Insight,
    OtpChallenge,
)
from app.auth import get_password_hash, create_access_token, delete_owner_and_data
from app.services.ai_service import VisionRequestError, _extract_json, parse_khata_sheet, parse_wholesaler_bill
import httpx


# A valid PNG signature is enough for the endpoint validation; Gemini itself is
# intentionally not contacted by these tests.
PNG_HEADER = b"\x89PNG\r\n\x1a\n" + b"test-image"


class ApiSmokeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db_file = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        cls.db_file.close()
        cls.engine = create_engine(
            f"sqlite:///{cls.db_file.name}", connect_args={"check_same_thread": False}
        )
        cls.session_factory = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)
        Base.metadata.create_all(bind=cls.engine)
        db = cls.session_factory()
        db.add(User(username="demo", email="demo@example.com", hashed_password=get_password_hash("demo-password")))
        db.commit()
        db.close()

        def override_get_db():
            db = cls.session_factory()
            try:
                yield db
            finally:
                db.close()

        cls.original_allow_demo_auth = get_settings().allow_demo_auth
        get_settings().allow_demo_auth = True

        app.dependency_overrides[get_db] = override_get_db
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        get_settings().allow_demo_auth = cls.original_allow_demo_auth
        app.dependency_overrides.clear()
        cls.engine.dispose()
        os.unlink(cls.db_file.name)

    def test_store_workflow(self):
        health = self.client.get("/api/v1/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "healthy")

        registration = self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "owner",
                "email": "owner@example.com",
                "password": "safe-password",
                "full_name": "Store Owner",
            },
        )
        self.assertEqual(registration.status_code, 200)
        token = registration.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        self.assertEqual(self.client.get("/api/v1/auth/me", headers=headers).status_code, 200)

        product = self.client.post(
            "/api/v1/inventory/",
            json={
                "name": "Test Rice",
                "category": "Grocery",
                "stock": 10,
                "unit": "kg",
                "cost_price": 40,
                "sell_price": 50,
                "min_stock": 2,
                "barcode": "TEST-RICE-001",
            },
        )
        self.assertEqual(product.status_code, 201)
        product_id = product.json()["id"]

        duplicate_barcode = self.client.post(
            "/api/v1/inventory/",
            json={"name": "Duplicate Rice", "category": "Grocery", "barcode": "TEST-RICE-001"},
        )
        self.assertEqual(duplicate_barcode.status_code, 409)

        customer = self.client.post(
            "/api/v1/khata/customers",
            json={"name": "Test Customer", "phone": "9999999999", "credit_limit": 150},
        )
        self.assertEqual(customer.status_code, 201)
        customer_id = customer.json()["id"]

        duplicate_customer = self.client.post(
            "/api/v1/khata/customers",
            json={"name": "Duplicate Customer", "phone": "9999999999"},
        )
        self.assertEqual(duplicate_customer.status_code, 409)

        sale = self.client.post(
            "/api/v1/sales/",
            json={
                "customer_id": customer_id,
                "payment_mode": "Udhaar",
                "total_amount": 100,
                "items": [
                    {
                        "product_id": product_id,
                        "product_name": "Test Rice",
                        "quantity": 2,
                        "unit": "kg",
                        "unit_price": 50,
                        "subtotal": 100,
                    }
                ],
            },
        )
        self.assertEqual(sale.status_code, 201)
        self.assertEqual(sale.json()["payment_mode"], "Udhaar")

        product_after_sale = self.client.get(f"/api/v1/inventory/{product_id}")
        self.assertEqual(product_after_sale.json()["stock"], 8)
        customer_after_sale = self.client.get(f"/api/v1/khata/customers/{customer_id}")
        self.assertEqual(customer_after_sale.json()["pending_amount"], 100)

        mismatched_total = self.client.post(
            "/api/v1/sales/",
            json={
                "payment_mode": "Cash",
                "total_amount": 1,
                "items": [{"product_id": product_id, "product_name": "Test Rice", "quantity": 1, "unit": "kg", "unit_price": 50, "subtotal": 50}],
            },
        )
        self.assertEqual(mismatched_total.status_code, 400)

        tampered_price = self.client.post(
            "/api/v1/sales/",
            json={
                "payment_mode": "Cash",
                "total_amount": 2,
                "items": [{"product_id": product_id, "product_name": "Test Rice", "quantity": 2, "unit": "kg", "unit_price": 1, "subtotal": 2}],
            },
        )
        self.assertEqual(tampered_price.status_code, 400)

        insufficient_stock = self.client.post(
            "/api/v1/sales/",
            json={
                "payment_mode": "Cash",
                "total_amount": 450,
                "items": [{"product_id": product_id, "product_name": "Test Rice", "quantity": 9, "unit": "kg", "unit_price": 50, "subtotal": 450}],
            },
        )
        self.assertEqual(insufficient_stock.status_code, 400)

        credit_limit = self.client.post(
            "/api/v1/sales/",
            json={
                "customer_id": customer_id,
                "payment_mode": "Udhaar",
                "total_amount": 100,
                "items": [{"product_id": product_id, "product_name": "Test Rice", "quantity": 2, "unit": "kg", "unit_price": 50, "subtotal": 100}],
            },
        )
        self.assertEqual(credit_limit.status_code, 400)

        self.assertEqual(self.client.get("/api/v1/dashboard/stats").status_code, 200)
        forecast = self.client.get("/api/v1/dashboard/sales-forecast?days=7")
        self.assertEqual(forecast.status_code, 200)
        self.assertEqual(forecast.json()["horizon_days"], 7)
        self.assertIn("predictions", forecast.json())
        self.assertEqual(self.client.get("/api/v1/insights/").status_code, 200)

    def test_invalid_payment_mode_is_rejected(self):
        response = self.client.post(
            "/api/v1/sales/",
            json={
                "payment_mode": "Cheque",
                "total_amount": 1,
                "items": [
                    {
                        "product_name": "Untracked item",
                        "quantity": 1,
                        "unit_price": 1,
                        "subtotal": 1,
                    }
                ],
            },
        )
        self.assertEqual(response.status_code, 400)

    def test_supplier_purchase_increases_stock_and_tracks_due(self):
        product = self.client.post("/api/v1/inventory/", json={"name": "Purchase Test Item", "category": "Grocery", "stock": 2, "cost_price": 10, "sell_price": 15, "barcode": "PURCHASE-ITEM-1"})
        self.assertEqual(product.status_code, 201)
        supplier = self.client.post("/api/v1/purchases/suppliers", json={"name": "Test Wholesaler", "phone": "9876543210"})
        self.assertEqual(supplier.status_code, 201)
        purchase = self.client.post("/api/v1/purchases/", json={"supplier_id": supplier.json()["id"], "bill_number": "SUP-100", "payment_mode": "UPI", "paid_amount": 30, "items": [{"product_id": product.json()["id"], "quantity": 5, "cost_price": 12}]})
        self.assertEqual(purchase.status_code, 201)
        self.assertEqual(purchase.json()["total_amount"], 60)
        self.assertEqual(purchase.json()["due_amount"], 30)
        self.assertEqual(self.client.get(f"/api/v1/inventory/{product.json()['id']}").json()["stock"], 7)
        self.assertEqual(self.client.get("/api/v1/purchases/suppliers").json()[0]["pending_amount"], 30)

        overpay = self.client.post(f"/api/v1/purchases/suppliers/{supplier.json()['id']}/pay", json={"amount": 50})
        self.assertEqual(overpay.status_code, 400)
        settled = self.client.post(f"/api/v1/purchases/suppliers/{supplier.json()['id']}/pay", json={"amount": 30})
        self.assertEqual(settled.status_code, 200)
        self.assertEqual(settled.json()["pending_amount"], 0)

    def test_full_sale_return_restores_stock(self):
        product = self.client.post("/api/v1/inventory/", json={"name": "Return Item", "category": "Grocery", "stock": 4, "cost_price": 5, "sell_price": 10, "barcode": "RETURN-1"})
        sale = self.client.post("/api/v1/sales/", json={"payment_mode": "Cash", "total_amount": 20, "items": [{"product_id": product.json()["id"], "product_name": "Return Item", "quantity": 2, "unit_price": 10, "subtotal": 20}]})
        self.assertEqual(sale.status_code, 201)
        returned = self.client.post(f"/api/v1/sales/{sale.json()['id']}/return")
        self.assertEqual(returned.status_code, 200)
        self.assertTrue(returned.json()["is_returned"])
        self.assertEqual(self.client.get(f"/api/v1/inventory/{product.json()['id']}").json()["stock"], 4)

    def test_expenses_and_profit_loss_report(self):
        expense = self.client.post("/api/v1/expenses/", json={"category": "Electricity", "amount": 450, "payment_mode": "UPI", "note": "December bill"})
        self.assertEqual(expense.status_code, 201)
        self.assertEqual(self.client.get("/api/v1/expenses/").status_code, 200)
        report = self.client.get("/api/v1/expenses/report/profit-loss")
        self.assertEqual(report.status_code, 200)
        self.assertGreaterEqual(report.json()["operating_expenses"], 450)

    def test_backup_export_contains_store_data_sections(self):
        backup = self.client.get("/api/v1/backup/export")
        self.assertEqual(backup.status_code, 200)
        self.assertEqual(backup.json()["format"], "smartdukaan-backup-v1")
        self.assertIn("products", backup.json())
        self.assertIn("sales", backup.json())

    def test_college_demo_integrations_are_explicitly_simulated(self):
        gst = self.client.post("/api/v1/demo/gst-document", json={"invoice_no": "DEMO-1", "amount": 100})
        self.assertEqual(gst.status_code, 200)
        self.assertTrue(gst.json()["demo"])
        self.assertIn("DEMO", gst.json()["irn"])
        message = self.client.post("/api/v1/demo/message", json={"channel": "WhatsApp", "recipient": "919876543210", "message": "test"})
        self.assertEqual(message.status_code, 200)
        self.assertEqual(message.json()["status"], "SIMULATED QUEUED")

    def test_sale_supports_discount_roundoff_and_split_payment(self):
        product = self.client.post(
            "/api/v1/inventory/",
            json={"name": "Split Payment Item", "category": "Grocery", "stock": 10, "cost_price": 40, "sell_price": 50, "barcode": "SPLIT-PAY-1"},
        )
        self.assertEqual(product.status_code, 201)
        customer = self.client.post("/api/v1/khata/customers", json={"name": "Split Customer", "phone": "9898989898", "credit_limit": 100})
        self.assertEqual(customer.status_code, 201)
        sale = self.client.post(
            "/api/v1/sales/",
            json={
                "customer_id": customer.json()["id"], "payment_mode": "Cash", "total_amount": 95,
                "discount_amount": 6, "round_off_amount": 1,
                "payments": [{"mode": "Cash", "amount": 50}, {"mode": "Udhaar", "amount": 45}],
                "items": [{"product_id": product.json()["id"], "product_name": "Split Payment Item", "quantity": 2, "unit_price": 50, "subtotal": 100}],
            },
        )
        self.assertEqual(sale.status_code, 201)
        self.assertEqual(sale.json()["subtotal_amount"], 100)
        self.assertEqual(sale.json()["discount_amount"], 6)
        self.assertEqual(len(sale.json()["payments"]), 2)
        after = self.client.get(f"/api/v1/khata/customers/{customer.json()['id']}")
        self.assertEqual(after.json()["pending_amount"], 45)

    def test_scan_endpoint_requires_configured_gemini_key(self):
        settings = get_settings()
        original_key = settings.gemini_api_key
        original_provider = settings.ai_provider
        settings.gemini_api_key = ""
        settings.ai_provider = "gemini"
        try:
            response = self.client.post(
                "/api/v1/ai/scan-bill",
                files={"file": ("bill.png", PNG_HEADER, "image/png")},
            )
        finally:
            settings.gemini_api_key = original_key
            settings.ai_provider = original_provider
        self.assertEqual(response.status_code, 503)
        self.assertIn("GEMINI_API_KEY", response.json()["detail"])

    def test_scanners_reject_spoofed_image_type(self):
        response = self.client.post(
            "/api/v1/ai/scan-bill",
            files={"file": ("bill.png", b"not-an-image", "image/png")},
        )
        self.assertEqual(response.status_code, 415)

    def test_scanners_enforce_upload_limit_while_reading(self):
        settings = get_settings()
        original_limit = settings.max_upload_size_mb
        settings.max_upload_size_mb = 0
        try:
            response = self.client.post(
                "/api/v1/ai/scan-khata",
                files={"file": ("khata.png", PNG_HEADER, "image/png")},
            )
        finally:
            settings.max_upload_size_mb = original_limit
        self.assertEqual(response.status_code, 413)

    def test_malformed_vision_data_is_rejected_before_persistence(self):
        malformed_bill = {"items": "not a list", "total_amount": 30}
        with patch("app.services.ai_service._read_vision_json", return_value=malformed_bill):
            with self.assertRaises(VisionRequestError):
                parse_wholesaler_bill(PNG_HEADER, "image/png")

        malformed_khata = {"entries": [{"customer_name": "Asha", "amount": 50, "type": "OTHER"}]}
        with patch("app.services.ai_service._read_vision_json", return_value=malformed_khata):
            with self.assertRaises(VisionRequestError):
                parse_khata_sheet(PNG_HEADER, "image/png")

    def test_local_ollama_vision_provider_uses_local_api(self):
        settings = get_settings()
        original_provider = settings.ai_provider
        original_model = settings.ollama_model
        original_url = settings.ollama_base_url
        settings.ai_provider = "ollama"
        settings.ollama_model = "test-vision"
        settings.ollama_base_url = "http://127.0.0.1:11434"
        response = Mock()
        response.raise_for_status.return_value = None
        response.json.return_value = {
            "message": {
                "content": '{"supplier_name":"Local Supplier","bill_number":"L-1","bill_date":"2026-12-09","items":[],"total_amount":0,"status":"needs_review"}'
            }
        }
        try:
            with patch("app.services.ai_service.httpx.post", return_value=response) as post:
                parsed = parse_wholesaler_bill(PNG_HEADER, "image/png")
        finally:
            settings.ai_provider = original_provider
            settings.ollama_model = original_model
            settings.ollama_base_url = original_url
        self.assertEqual(parsed["supplier_name"], "Local Supplier")
        self.assertEqual(post.call_args.args[0], "http://127.0.0.1:11434/api/chat")
        self.assertEqual(post.call_args.kwargs["json"]["model"], "test-vision")

    def test_ai_status_reports_installed_local_model(self):
        settings = get_settings()
        original_provider = settings.ai_provider
        original_model = settings.ollama_model
        settings.ai_provider = "ollama"
        settings.ollama_model = "gemma4"
        response = Mock()
        response.raise_for_status.return_value = None
        response.json.return_value = {"models": [{"name": "gemma4:latest"}]}
        try:
            with patch("app.services.ai_service.httpx.get", return_value=response):
                status_response = self.client.get("/api/v1/ai/status")
        finally:
            settings.ai_provider = original_provider
            settings.ollama_model = original_model
        self.assertEqual(status_response.status_code, 200)
        self.assertEqual(status_response.json()["provider"], "ollama")
        self.assertTrue(status_response.json()["local"])
        self.assertTrue(status_response.json()["runtime_available"])
        self.assertTrue(status_response.json()["model_available"])

    def test_unknown_voice_product_is_not_given_an_invented_price(self):
        settings = get_settings()
        original_key = settings.gemini_api_key
        settings.gemini_api_key = ""
        try:
            response = self.client.post(
                "/api/v1/ai/voice-billing",
                json={"audio_text": "two completely unknown products"},
            )
        finally:
            settings.gemini_api_key = original_key
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["items"], [])
        self.assertEqual(response.json()["total_amount"], 0)
        self.assertEqual(response.json()["confidence_score"], 0)

    def test_voice_billing_understands_hindi_and_marathi_retail_words(self):
        product = self.client.post(
            "/api/v1/inventory/",
            json={
                "name": "Tata Salt",
                "category": "Grocery",
                "stock": 30,
                "unit": "pkt",
                "cost_price": 15,
                "sell_price": 20,
                "barcode": "NATIVE-VOICE-SALT-1",
            },
        )
        self.assertEqual(product.status_code, 201)

        hindi = self.client.post(
            "/api/v1/ai/voice-billing",
            json={"audio_text": "दो पैकेट नमक नकद", "language": "hi"},
        )
        self.assertEqual(hindi.status_code, 200)
        self.assertEqual(hindi.json()["payment_mode"], "Cash")
        self.assertEqual(hindi.json()["items"][0]["quantity"], 2)

        marathi = self.client.post(
            "/api/v1/ai/voice-billing",
            json={"audio_text": "तीन पॅकेट मीठ रोख", "language": "mr"},
        )
        self.assertEqual(marathi.status_code, 200)
        self.assertEqual(marathi.json()["payment_mode"], "Cash")
        self.assertEqual(marathi.json()["items"][0]["quantity"], 3)

    def test_khata_import_does_not_fuzzy_match_a_customer(self):
        known_customer = self.client.post(
            "/api/v1/khata/customers",
            json={"name": "Ravi Sharma", "phone": "8888888888"},
        )
        self.assertEqual(known_customer.status_code, 201)
        known_customer_id = known_customer.json()["id"]

        imported = self.client.post(
            "/api/v1/ai/scan-khata/apply",
            json={"entries": [{"customer_name": "Ravi", "amount": 75, "type": "GIVEN"}]},
        )
        self.assertEqual(imported.status_code, 200)
        self.assertEqual(imported.json()["created_customers"], 1)

        known_customer_after = self.client.get(f"/api/v1/khata/customers/{known_customer_id}")
        self.assertEqual(known_customer_after.json()["pending_amount"], 0)

    def test_sale_rejects_unknown_customer_id(self):
        response = self.client.post(
            "/api/v1/sales/",
            json={
                "customer_id": 999_999,
                "payment_mode": "Cash",
                "total_amount": 10,
                "items": [{"product_name": "Manual item", "quantity": 1, "unit_price": 10, "subtotal": 10}],
            },
        )
        self.assertEqual(response.status_code, 404)

    def test_sale_does_not_prefix_match_customer_name(self):
        existing = self.client.post(
            "/api/v1/khata/customers",
            json={"name": "Anita Gupta", "phone": "7777777777"},
        )
        self.assertEqual(existing.status_code, 201)

        sale = self.client.post(
            "/api/v1/sales/",
            json={
                "customer_name": "Anita",
                "payment_mode": "Cash",
                "total_amount": 10,
                "items": [{"product_name": "Manual item", "quantity": 1, "unit_price": 10, "subtotal": 10}],
            },
        )
        self.assertEqual(sale.status_code, 201)
        self.assertIsNone(sale.json()["customer_id"])
        self.assertEqual(sale.json()["customer_name"], "Anita")

    def test_registration_normalizes_email_and_enforces_password_length(self):
        response = self.client.post(
            "/api/v1/auth/register",
            json={"username": " new-owner ", "email": " NEW@EXAMPLE.COM ", "password": "secure-pass"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["username"], "new-owner")
        self.assertEqual(response.json()["user"]["email"], "new@example.com")

        self.assertEqual(
            self.client.post(
                "/api/v1/auth/register",
                json={"username": "short-password", "email": "short@example.com", "password": "short"},
            ).status_code,
            422,
        )

    def test_me_requires_authentication_when_demo_mode_is_disabled(self):
        settings = get_settings()
        original_value = settings.allow_demo_auth
        settings.allow_demo_auth = False
        try:
            response = self.client.get("/api/v1/auth/me")
        finally:
            settings.allow_demo_auth = original_value
        self.assertEqual(response.status_code, 401)

    def test_bill_apply_rejects_unpriced_items_without_creating_inventory(self):
        response = self.client.post(
            "/api/v1/ai/scan-bill/apply",
            json={
                "items": [
                    {"product_name": "Atomic Test Oil", "quantity": 1, "cost_price": 90, "mrp": 100},
                    {"product_name": "Unreadable Price", "quantity": 1, "cost_price": 0, "mrp": 0},
                ]
            },
        )
        self.assertEqual(response.status_code, 422)
        products = self.client.get("/api/v1/inventory/?search=Atomic%20Test%20Oil")
        self.assertEqual(products.status_code, 200)
        self.assertEqual(products.json(), [])

    def test_product_with_sale_history_cannot_be_deleted(self):
        product = self.client.post(
            "/api/v1/inventory/",
            json={
                "name": "Protected Product",
                "category": "Grocery",
                "stock": 3,
                "cost_price": 10,
                "sell_price": 15,
                "barcode": "PROTECTED-PRODUCT-1",
            },
        )
        self.assertEqual(product.status_code, 201)
        product_id = product.json()["id"]
        sale = self.client.post(
            "/api/v1/sales/",
            json={
                "payment_mode": "Cash",
                "total_amount": 15,
                "items": [{"product_id": product_id, "product_name": "Protected Product", "quantity": 1, "unit_price": 15, "subtotal": 15}],
            },
        )
        self.assertEqual(sale.status_code, 201)
        deleted = self.client.delete(f"/api/v1/inventory/{product_id}")
        self.assertEqual(deleted.status_code, 409)

    def test_invoice_number_collisions_return_a_retryable_error(self):
        with patch("app.routes.sales.random.randint", return_value=1111):
            first = self.client.post(
                "/api/v1/sales/",
                json={
                    "payment_mode": "Cash",
                    "total_amount": 10,
                    "items": [{"product_name": "Manual item", "quantity": 1, "unit_price": 10, "subtotal": 10}],
                },
            )
            second = self.client.post(
                "/api/v1/sales/",
                json={
                    "payment_mode": "Cash",
                    "total_amount": 10,
                    "items": [{"product_name": "Manual item", "quantity": 1, "unit_price": 10, "subtotal": 10}],
                },
            )
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 503)

    def test_request_limits_are_enforced(self):
        self.assertEqual(self.client.get("/api/v1/inventory/?limit=201").status_code, 422)
        self.assertEqual(self.client.get("/api/v1/sales/?skip=-1").status_code, 422)
        self.assertEqual(
            self.client.post("/api/v1/ai/chat", json={"message": "x" * 2001}).status_code,
            422,
        )

    def test_production_mode_requires_a_token(self):
        settings = get_settings()
        original_value = settings.allow_demo_auth
        settings.allow_demo_auth = False
        try:
            response = self.client.get("/api/v1/inventory/")
        finally:
            settings.allow_demo_auth = original_value
        self.assertEqual(response.status_code, 401)

    def test_insecure_production_settings_are_rejected(self):
        settings = Settings(
            app_env="production",
            debug=True,
            allow_demo_auth=True,
            jwt_secret_key="kiranamind-dev-secret-key-2026",
        )
        with self.assertRaises(RuntimeError):
            settings.validate_for_startup()

    def test_unknown_ai_provider_is_rejected(self):
        with self.assertRaises(RuntimeError):
            Settings(ai_provider="unknown").validate_for_startup()

    def test_cloud_gemini_status_is_reported(self):
        settings = get_settings()
        original_provider = settings.ai_provider
        original_key = settings.gemini_api_key
        settings.ai_provider = "gemini"
        settings.gemini_api_key = "test-key"
        try:
            res = self.client.get("/api/v1/ai/status")
        finally:
            settings.ai_provider = original_provider
            settings.gemini_api_key = original_key
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["provider"], "gemini")
        self.assertFalse(res.json()["local"])
        self.assertTrue(res.json()["configured"])
        self.assertTrue(res.json()["runtime_available"])

    def test_copilot_uses_gemini_and_falls_back_when_offline(self):
        settings = get_settings()
        original_provider = settings.ai_provider
        original_key = settings.gemini_api_key
        settings.ai_provider = "gemini"
        settings.gemini_api_key = "test-key"
        mock_res = Mock()
        mock_res.raise_for_status.return_value = None
        mock_res.json.return_value = {
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": '{"reply":"Aaj ki bikri sahi chal rahi hai.","suggested_actions":["View Sales"]}'
                    }]
                }
            }]
        }
        try:
            with patch("app.services.ai_service.httpx.post", return_value=mock_res):
                online_res = self.client.post(
                    "/api/v1/ai/chat",
                    json={"message": "Aaj ki bikri kaisi hai?", "conversation_history": [{"role": "user", "content": "Hi"}]},
                )
            self.assertEqual(online_res.status_code, 200)
            self.assertEqual(online_res.json()["reply"], "Aaj ki bikri sahi chal rahi hai.")
            self.assertEqual(online_res.json()["suggested_actions"], ["View Sales"])
            self.assertEqual(_extract_json('```json\n{"ok": true}\n```'), {"ok": True})

            with patch("app.services.ai_service.httpx.post", side_effect=httpx.ConnectError("offline")):
                fallback_res = self.client.post(
                    "/api/v1/ai/chat",
                    json={"message": "Aaj ki bikri kitni hui?"},
                )
            self.assertEqual(fallback_res.status_code, 200)
            self.assertIn("bikri", fallback_res.json()["reply"].lower())
        finally:
            settings.ai_provider = original_provider
            settings.gemini_api_key = original_key

    def test_gemini_voice_nlu_and_audio_upload_use_catalog_prices(self):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={"username": "voice-owner", "email": "voice@example.com", "password": "voice-password"},
        )
        headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
        prod = self.client.post(
            "/api/v1/inventory/",
            headers=headers,
            json={"name": "Aashirvaad Besan", "category": "Grocery", "stock": 15, "unit": "pkt", "cost_price": 65, "sell_price": 80},
        )
        prod_id = prod.json()["id"]

        settings = get_settings()
        original_provider = settings.ai_provider
        original_key = settings.gemini_api_key
        settings.ai_provider = "gemini"
        settings.gemini_api_key = "test-key"

        nlu_resp = Mock()
        nlu_resp.raise_for_status.return_value = None
        nlu_resp.json.return_value = {
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": f'{{"customer_id": null, "customer_name": "Walk-in Customer", "payment_mode": "UPI", "items": [{{"product_id": {prod_id}, "quantity": 2, "unit": "pkt"}}, {{"product_id": 999999, "quantity": 5, "unit": "kg"}}]}}'
                    }]
                }
            }]
        }
        audio_resp = Mock()
        audio_resp.raise_for_status.return_value = None
        audio_resp.json.return_value = {
            "candidates": [{
                "content": {
                    "parts": [{"text": '{"transcript": "2 packet Aashirvaad Besan upi"}'}]
                }
            }]
        }
        try:
            with patch("app.services.ai_service.httpx.post", return_value=nlu_resp):
                voice_res = self.client.post(
                    "/api/v1/ai/voice-billing",
                    headers=headers,
                    json={"audio_text": "chana flour do packet phonepe"},
                )
            self.assertEqual(voice_res.status_code, 200)
            self.assertEqual(len(voice_res.json()["items"]), 1)
            self.assertEqual(voice_res.json()["items"][0]["product_id"], prod_id)
            self.assertEqual(voice_res.json()["total_amount"], 160.0)
            self.assertEqual(voice_res.json()["payment_mode"], "UPI")

            with patch("app.services.ai_service.httpx.post", return_value=audio_resp):
                aud_res = self.client.post(
                    "/api/v1/ai/voice-billing/audio",
                    headers=headers,
                    files={"file": ("order.webm", b"WEBM_AUDIO_BYTES", "audio/webm;codecs=opus")},
                )
            self.assertEqual(aud_res.status_code, 200)
            self.assertEqual(aud_res.json()["items"][0]["product_id"], prod_id)
            self.assertEqual(aud_res.json()["total_amount"], 160.0)

            bad_audio = self.client.post(
                "/api/v1/ai/voice-billing/audio",
                headers=headers,
                files={"file": ("order.txt", b"hello", "text/plain")},
            )
            self.assertEqual(bad_audio.status_code, 415)
        finally:
            settings.ai_provider = original_provider
            settings.gemini_api_key = original_key

    def test_scanners_and_insights_are_owner_scoped(self):
        owner_a = self.client.post(
            "/api/v1/auth/register",
            json={"username": "scope-a", "email": "scopea@example.com", "password": "scope-password"},
        )
        owner_b = self.client.post(
            "/api/v1/auth/register",
            json={"username": "scope-b", "email": "scopeb@example.com", "password": "scope-password"},
        )
        headers_a = {"Authorization": f"Bearer {owner_a.json()['access_token']}"}
        headers_b = {"Authorization": f"Bearer {owner_b.json()['access_token']}"}

        self.client.post(
            "/api/v1/inventory/",
            headers=headers_a,
            json={"name": "Low Stock Scope A", "category": "Grocery", "stock": 1, "min_stock": 10, "cost_price": 20, "sell_price": 25},
        )
        insights_a = self.client.post("/api/v1/insights/recalculate", headers=headers_a).json()
        self.assertGreaterEqual(len(insights_a), 1)
        self.assertEqual(self.client.delete(f"/api/v1/insights/{insights_a[0]['id']}", headers=headers_b).status_code, 404)

        self.assertEqual(
            self.client.post(
                "/api/v1/ai/scan-bill/apply",
                headers=headers_b,
                json={"items": [{"product_name": "Scoped B Oil", "quantity": 3, "cost_price": 100, "mrp": 120}]},
            ).status_code,
            200,
        )
        self.assertEqual(self.client.get("/api/v1/inventory/?search=Scoped%20B%20Oil", headers=headers_a).json(), [])
        self.assertEqual(len(self.client.get("/api/v1/inventory/?search=Scoped%20B%20Oil", headers=headers_b).json()), 1)

        self.assertEqual(
            self.client.post(
                "/api/v1/ai/scan-khata/apply",
                headers=headers_b,
                json={"entries": [{"customer_name": "Scoped Khata B", "amount": 90, "type": "GIVEN"}]},
            ).status_code,
            200,
        )
        self.assertEqual(self.client.get("/api/v1/khata/customers?search=Scoped%20Khata%20B", headers=headers_a).json(), [])
        self.assertEqual(len(self.client.get("/api/v1/khata/customers?search=Scoped%20Khata%20B", headers=headers_b).json()), 1)

    def test_returned_sales_excluded_from_metrics_and_real_supplier_dues_used(self):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={"username": "metrics-owner", "email": "metrics@example.com", "password": "metrics-password"},
        )
        headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
        prod = self.client.post(
            "/api/v1/inventory/",
            headers=headers,
            json={"name": "Metrics Sugar", "category": "Grocery", "stock": 20, "cost_price": 35, "sell_price": 45},
        ).json()
        sup = self.client.post(
            "/api/v1/purchases/suppliers",
            headers=headers,
            json={"name": "Metrics Wholesaler", "phone": "9111111111"},
        ).json()

        # Without supplier dues, cashflow_forecast is not invented
        no_dues_insights = self.client.post("/api/v1/insights/recalculate", headers=headers).json()
        self.assertFalse(any(ins["type"] == "cashflow_forecast" for ins in no_dues_insights))

        # With supplier dues, cashflow_forecast reflects real due balance
        self.client.post(
            "/api/v1/purchases/",
            headers=headers,
            json={"supplier_id": sup["id"], "payment_mode": "Cash", "paid_amount": 0, "items": [{"product_id": prod["id"], "quantity": 10, "cost_price": 35}]},
        )
        with_dues_insights = self.client.post("/api/v1/insights/recalculate", headers=headers).json()
        cashflow_alerts = [ins for ins in with_dues_insights if ins["type"] == "cashflow_forecast"]
        self.assertEqual(len(cashflow_alerts), 1)
        self.assertEqual(cashflow_alerts[0]["capital_at_risk"], 350.0)

        sale = self.client.post(
            "/api/v1/sales/",
            headers=headers,
            json={"payment_mode": "Cash", "total_amount": 90, "items": [{"product_id": prod["id"], "product_name": "Metrics Sugar", "quantity": 2, "unit_price": 45, "subtotal": 90}]},
        ).json()
        self.client.post(f"/api/v1/sales/{sale['id']}/return", headers=headers)

        stats = self.client.get("/api/v1/dashboard/stats", headers=headers).json()
        self.assertEqual(stats["today_sales"], 0.0)
        self.assertEqual(stats["today_orders"], 0)
        pnl = self.client.get("/api/v1/expenses/report/profit-loss", headers=headers).json()
        self.assertEqual(pnl["revenue"], 0.0)

    def test_backup_export_import_and_owner_delete_cascade(self):
        src = self.client.post(
            "/api/v1/auth/register",
            json={"username": "backup-src", "email": "backupsrc@example.com", "password": "backup-password"},
        )
        dst = self.client.post(
            "/api/v1/auth/register",
            json={"username": "backup-dst", "email": "backupdst@example.com", "password": "backup-password"},
        )
        src_headers = {"Authorization": f"Bearer {src.json()['access_token']}"}
        dst_headers = {"Authorization": f"Bearer {dst.json()['access_token']}"}
        src_owner_id = src.json()["user"]["id"]

        prod = self.client.post(
            "/api/v1/inventory/",
            headers=src_headers,
            json={"name": "Backup Chai", "category": "Beverages", "stock": 12, "cost_price": 100, "sell_price": 120, "barcode": "BACKUP-CHAI-1"},
        ).json()
        cust = self.client.post(
            "/api/v1/khata/customers",
            headers=src_headers,
            json={"name": "Backup Customer", "phone": "9222222222", "credit_limit": 2000},
        ).json()
        sup = self.client.post(
            "/api/v1/purchases/suppliers",
            headers=src_headers,
            json={"name": "Backup Supplier", "phone": "9333333333"},
        ).json()
        self.client.post(
            "/api/v1/purchases/",
            headers=src_headers,
            json={"supplier_id": sup["id"], "payment_mode": "Cash", "paid_amount": 50, "items": [{"product_id": prod["id"], "quantity": 1, "cost_price": 100}]},
        )
        self.client.post(
            "/api/v1/expenses/",
            headers=src_headers,
            json={"category": "Rent", "amount": 500, "payment_mode": "Cash"},
        )
        self.client.post(
            "/api/v1/sales/",
            headers=src_headers,
            json={
                "customer_id": cust["id"],
                "payment_mode": "Cash",
                "total_amount": 120,
                "payments": [{"mode": "Cash", "amount": 60}, {"mode": "Udhaar", "amount": 60}],
                "items": [{"product_id": prod["id"], "product_name": "Backup Chai", "quantity": 1, "unit_price": 120, "subtotal": 120}],
            },
        )

        exported = self.client.get("/api/v1/backup/export", headers=src_headers).json()
        imported = self.client.post(
            "/api/v1/backup/import",
            headers=dst_headers,
            json={**exported, "mode": "replace"},
        )
        self.assertEqual(imported.status_code, 200)
        self.assertEqual(imported.json()["restored"]["products"], 1)
        self.assertEqual(imported.json()["restored"]["customers"], 1)
        self.assertEqual(imported.json()["restored"]["sales"], 1)
        self.assertEqual(len(self.client.get("/api/v1/inventory/?search=Backup%20Chai", headers=dst_headers).json()), 1)

        db = self.session_factory()
        try:
            delete_owner_and_data(src_owner_id, db)
            self.assertEqual(db.query(Product).filter(Product.owner_id == src_owner_id).count(), 0)
            self.assertEqual(db.query(Purchase).filter(Purchase.owner_id == src_owner_id).count(), 0)
            self.assertEqual(db.query(Supplier).filter(Supplier.owner_id == src_owner_id).count(), 0)
            self.assertEqual(db.query(Expense).filter(Expense.owner_id == src_owner_id).count(), 0)
            self.assertEqual(db.query(Sale).filter(Sale.owner_id == src_owner_id).count(), 0)
            self.assertEqual(db.query(User).filter(User.id == src_owner_id).count(), 0)
        finally:
            db.close()

    def test_owner_reset_password_account_summary_and_self_delete(self):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "selfdel-owner",
                "email": "selfdel@example.com",
                "password": "initial-password",
                "gstin": "07AABCS1429B1Z5",
            },
        )
        self.assertEqual(reg.status_code, 200)
        headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        wrong_reset = self.client.post(
            "/api/v1/auth/reset-password",
            headers=headers,
            json={"current_password": "wrong-password", "new_password": "updated-password"},
        )
        self.assertEqual(wrong_reset.status_code, 400)

        ok_reset = self.client.post(
            "/api/v1/auth/reset-password",
            headers=headers,
            json={"current_password": "initial-password", "new_password": "updated-password"},
        )
        self.assertEqual(ok_reset.status_code, 200)

        relogin = self.client.post(
            "/api/v1/auth/login",
            json={"username": "selfdel-owner", "password": "updated-password", "role": "owner"},
        )
        self.assertEqual(relogin.status_code, 200)

        summary = self.client.get("/api/v1/auth/account-summary", headers=headers)
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.json()["owner"]["gstin"], "07AABCS1429B1Z5")

        deleted = self.client.delete("/api/v1/auth/account", headers=headers)
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(deleted.json()["status"], "deleted")
        self.assertIn("report", deleted.json())

    def test_strict_login_supports_phone_and_email_and_rejects_duplicate_phone(self):
        settings = get_settings()
        original_demo = settings.allow_demo_auth
        settings.allow_demo_auth = False
        try:
            reg = self.client.post(
                "/api/v1/auth/register",
                json={
                    "username": "phone-owner",
                    "email": "phoneowner@example.com",
                    "password": "strong-password",
                    "phone": "+91 98111-22333",
                },
            )
            self.assertEqual(reg.status_code, 200)
            self.assertEqual(reg.json()["user"]["phone"], "9811122333")

            dup_phone = self.client.post(
                "/api/v1/auth/register",
                json={
                    "username": "phone-owner-2",
                    "email": "phoneowner2@example.com",
                    "password": "strong-password",
                    "phone": "9811122333",
                },
            )
            self.assertEqual(dup_phone.status_code, 400)

            phone_login = self.client.post(
                "/api/v1/auth/login",
                json={"username": "+91 9811122333", "password": "strong-password", "role": "owner"},
            )
            self.assertEqual(phone_login.status_code, 200)
            self.assertEqual(phone_login.json()["user"]["username"], "phone-owner")

            email_login = self.client.post(
                "/api/v1/auth/login",
                json={"username": "PHONEOWNER@EXAMPLE.COM", "password": "strong-password", "role": "owner"},
            )
            self.assertEqual(email_login.status_code, 200)

            wrong_pass = self.client.post(
                "/api/v1/auth/login",
                json={"username": "9811122333", "password": "wrong-password", "role": "owner"},
            )
            self.assertEqual(wrong_pass.status_code, 401)
        finally:
            settings.allow_demo_auth = original_demo

    def test_mobile_otp_request_verify_rate_limit_and_lockout(self):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "otp-owner",
                "email": "otpowner@example.com",
                "password": "otp-password",
                "phone": "9700011223",
            },
        )
        self.assertEqual(reg.status_code, 200)

        settings = get_settings()
        original_sms = settings.sms_otp_provider
        original_sid = settings.twilio_account_sid
        original_tok = settings.twilio_auth_token
        original_from = settings.twilio_from_number
        settings.sms_otp_provider = "twilio"
        settings.twilio_account_sid = "AC_TEST"
        settings.twilio_auth_token = "tok_test"
        settings.twilio_from_number = "+15005550006"

        twilio_ok = Mock()
        twilio_ok.raise_for_status.return_value = None
        try:
            self.assertEqual(
                self.client.post("/api/v1/auth/otp/request", json={"phone": "9999000011", "role": "owner"}).status_code,
                404,
            )

            with patch("app.services.sms_service.httpx.post", return_value=twilio_ok) as post_sms:
                req = self.client.post(
                    "/api/v1/auth/otp/request",
                    json={"phone": "+91 97000 11223", "role": "owner"},
                )
            self.assertEqual(req.status_code, 200)
            self.assertEqual(req.json()["provider"], "twilio")
            sms_body = post_sms.call_args.kwargs["data"]["Body"]
            otp_code = next(tok.strip(".") for tok in sms_body.split() if tok.strip(".").isdigit() and len(tok.strip(".")) == 6)

            # Second request inside 30s cooldown is rate-limited
            self.assertEqual(
                self.client.post("/api/v1/auth/otp/request", json={"phone": "9700011223", "role": "owner"}).status_code,
                429,
            )

            # Wrong OTP returns 401; 5 wrong attempts locks the challenge
            for _ in range(4):
                self.assertEqual(
                    self.client.post("/api/v1/auth/otp/verify", json={"phone": "9700011223", "otp": "000000", "role": "owner"}).status_code,
                    401,
                )
            self.assertEqual(
                self.client.post("/api/v1/auth/otp/verify", json={"phone": "9700011223", "otp": "000000", "role": "owner"}).status_code,
                401,
            )
            self.assertEqual(
                self.client.post("/api/v1/auth/otp/verify", json={"phone": "9700011223", "otp": otp_code, "role": "owner"}).status_code,
                400,
            )

            # Clear cooldown in DB and issue a fresh OTP, then verify successfully
            db = self.session_factory()
            try:
                db.query(OtpChallenge).filter(OtpChallenge.phone == "9700011223").delete()
                db.commit()
            finally:
                db.close()

            with patch("app.services.sms_service.httpx.post", return_value=twilio_ok) as post_sms2:
                req2 = self.client.post("/api/v1/auth/otp/request", json={"phone": "9700011223", "role": "owner"})
            self.assertEqual(req2.status_code, 200)
            sms_body2 = post_sms2.call_args.kwargs["data"]["Body"]
            otp_code2 = next(tok.strip(".") for tok in sms_body2.split() if tok.strip(".").isdigit() and len(tok.strip(".")) == 6)

            verified = self.client.post(
                "/api/v1/auth/otp/verify",
                json={"phone": "9700011223", "otp": otp_code2, "role": "owner"},
            )
            self.assertEqual(verified.status_code, 200)
            token = verified.json()["access_token"]
            me = self.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
            self.assertEqual(me.status_code, 200)
            self.assertEqual(me.json()["username"], "otp-owner")

            with self.assertRaises(RuntimeError):
                Settings(
                    app_env="production",
                    debug=False,
                    allow_demo_auth=False,
                    jwt_secret_key="prod-secret-value",
                    sms_otp_provider="console",
                ).validate_for_startup()
        finally:
            settings.sms_otp_provider = original_sms
            settings.twilio_account_sid = original_sid
            settings.twilio_auth_token = original_tok
            settings.twilio_from_number = original_from

    def test_firebase_phone_login_verifies_signed_jwt_and_rejects_bad_tokens(self):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "fb-owner",
                "email": "fbowner@example.com",
                "password": "fb-password",
                "phone": "9822233444",
            },
        )
        self.assertEqual(reg.status_code, 200)

        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "firebase-test")])
        now = datetime.now(timezone.utc)
        cert = (
            x509.CertificateBuilder()
            .subject_name(subject)
            .issuer_name(issuer)
            .public_key(private_key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(minutes=5))
            .not_valid_after(now + timedelta(days=1))
            .sign(private_key, hashes.SHA256())
        )
        cert_pem = cert.public_bytes(serialization.Encoding.PEM).decode("utf-8")
        private_pem = private_key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ).decode("utf-8")

        project_id = "smartdukaan-test-proj"
        settings = get_settings()
        original_proj = settings.firebase_project_id
        settings.firebase_project_id = ""
        try:
            unconfigured = self.client.post(
                "/api/v1/auth/firebase/phone",
                json={"id_token": "x" * 32, "role": "owner"},
            )
            self.assertEqual(unconfigured.status_code, 503)

            settings.firebase_project_id = project_id
            valid_token = jose_jwt.encode(
                {
                    "sub": "firebase-uid-123",
                    "aud": project_id,
                    "iss": f"https://securetoken.google.com/{project_id}",
                    "iat": int(now.timestamp()),
                    "exp": int((now + timedelta(minutes=10)).timestamp()),
                    "phone_number": "+919822233444",
                },
                private_pem,
                algorithm="RS256",
                headers={"kid": "key-1"},
            )
            unregistered_token = jose_jwt.encode(
                {
                    "sub": "firebase-uid-999",
                    "aud": project_id,
                    "iss": f"https://securetoken.google.com/{project_id}",
                    "iat": int(now.timestamp()),
                    "exp": int((now + timedelta(minutes=10)).timestamp()),
                    "phone_number": "+919999888777",
                },
                private_pem,
                algorithm="RS256",
                headers={"kid": "key-1"},
            )
            wrong_aud_token = jose_jwt.encode(
                {
                    "sub": "firebase-uid-123",
                    "aud": "other-project",
                    "iss": f"https://securetoken.google.com/{project_id}",
                    "iat": int(now.timestamp()),
                    "exp": int((now + timedelta(minutes=10)).timestamp()),
                    "phone_number": "+919822233444",
                },
                private_pem,
                algorithm="RS256",
                headers={"kid": "key-1"},
            )

            with patch("app.services.firebase_auth_service._get_firebase_public_certs", return_value={"key-1": cert_pem}):
                ok = self.client.post(
                    "/api/v1/auth/firebase/phone",
                    json={"id_token": valid_token, "role": "owner"},
                )
                self.assertEqual(ok.status_code, 200)
                self.assertEqual(ok.json()["user"]["username"], "fb-owner")
                self.assertTrue(bool(ok.json()["access_token"]))

                missing = self.client.post(
                    "/api/v1/auth/firebase/phone",
                    json={"id_token": unregistered_token, "role": "owner"},
                )
                self.assertEqual(missing.status_code, 404)

                bad_aud = self.client.post(
                    "/api/v1/auth/firebase/phone",
                    json={"id_token": wrong_aud_token, "role": "owner"},
                )
                self.assertEqual(bad_aud.status_code, 401)
        finally:
            settings.firebase_project_id = original_proj


if __name__ == "__main__":
    unittest.main()
