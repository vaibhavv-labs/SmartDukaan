"""Mobile SMS OTP generation, hashing, and provider delivery helpers."""

import hashlib
import hmac
import re
import secrets
import httpx
from app.config import get_settings


class SmsConfigurationError(RuntimeError):
    """Raised when SMS OTP delivery is not configured."""


class SmsDeliveryError(RuntimeError):
    """Raised when an upstream SMS provider fails to deliver an OTP."""


def normalize_phone(raw_phone: str) -> str:
    """Normalize an Indian or E.164 phone input to 10 local digits when applicable."""
    digits = re.sub(r"\D+", "", raw_phone or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def mask_phone(normalized_phone: str) -> str:
    """Return a masked display string such as ******3210."""
    if len(normalized_phone) <= 4:
        return normalized_phone
    return ("*" * (len(normalized_phone) - 4)) + normalized_phone[-4:]


def to_e164_india(normalized_phone: str) -> str:
    """Format a 10-digit Indian phone number into +91XXXXXXXXXX."""
    if len(normalized_phone) == 10:
        return f"+91{normalized_phone}"
    return f"+{normalized_phone}"


def generate_otp_code() -> str:
    """Generate a cryptographically random 6-digit OTP."""
    return f"{secrets.randbelow(900000) + 100000}"


def hash_otp_code(phone: str, role: str, code: str) -> str:
    """Compute a keyed SHA-256 digest for storing OTP challenges safely."""
    secret = get_settings().jwt_secret_key
    material = f"{secret}:{phone}:{role}:{code}".encode("utf-8")
    return hashlib.sha256(material).hexdigest()


def verify_otp_hash(phone: str, role: str, code: str, expected_hash: str) -> bool:
    """Constant-time OTP hash check."""
    candidate = hash_otp_code(phone, role, code)
    return hmac.compare_digest(candidate, expected_hash)


def send_otp_sms(normalized_phone: str, otp_code: str) -> str:
    """Send a 6-digit OTP via the configured SMS provider and return provider name."""
    settings = get_settings()
    provider = settings.sms_otp_provider.strip().lower()
    if not provider:
        raise SmsConfigurationError(
            "SMS OTP is not configured. Set SMS_OTP_PROVIDER (twilio, msg91, fast2sms, or console for dev) in server/.env."
        )

    message = f"Your SmartDukaan verification OTP is {otp_code}. Valid for {settings.otp_expiry_seconds // 60} minutes."
    if provider == "console":
        if settings.app_env.lower() in {"production", "prod"}:
            raise SmsConfigurationError("Console OTP logging cannot be used in production.")
        print(f"[DEV SMS OTP] Phone {mask_phone(normalized_phone)} ({normalized_phone}) -> OTP: {otp_code}")
        return "console"

    if provider == "twilio":
        if not (settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number):
            raise SmsConfigurationError("Twilio credentials missing. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.")
        url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Messages.json"
        try:
            response = httpx.post(
                url,
                auth=(settings.twilio_account_sid, settings.twilio_auth_token),
                data={
                    "To": to_e164_india(normalized_phone),
                    "From": settings.twilio_from_number,
                    "Body": message,
                },
                timeout=15,
            )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise SmsDeliveryError("Failed to send OTP via Twilio. Check Twilio settings and number.") from exc
        return "twilio"

    if provider == "msg91":
        if not (settings.msg91_auth_key and settings.msg91_template_id):
            raise SmsConfigurationError("MSG91 credentials missing. Set MSG91_AUTH_KEY and MSG91_TEMPLATE_ID.")
        try:
            response = httpx.post(
                "https://control.msg91.com/api/v5/otp",
                headers={"authkey": settings.msg91_auth_key, "Content-Type": "application/json"},
                json={
                    "template_id": settings.msg91_template_id,
                    "mobile": to_e164_india(normalized_phone).lstrip("+"),
                    "otp": otp_code,
                },
                timeout=15,
            )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise SmsDeliveryError("Failed to send OTP via MSG91.") from exc
        return "msg91"

    if provider == "fast2sms":
        if not settings.fast2sms_api_key:
            raise SmsConfigurationError("Fast2SMS key missing. Set FAST2SMS_API_KEY.")
        try:
            response = httpx.post(
                "https://www.fast2sms.com/dev/bulkV2",
                headers={"authorization": settings.fast2sms_api_key, "Content-Type": "application/json"},
                json={
                    "route": "otp",
                    "variables_values": otp_code,
                    "numbers": normalized_phone[-10:],
                },
                timeout=15,
            )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise SmsDeliveryError("Failed to send OTP via Fast2SMS.") from exc
        return "fast2sms"

    raise SmsConfigurationError(f"Unsupported SMS_OTP_PROVIDER '{settings.sms_otp_provider}'.")
