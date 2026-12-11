"""Firebase ID Token verification using Google's official X.509 public keys."""

import re
import time
from typing import Any, Dict, Tuple
from cryptography import x509
import httpx
from jose import JWTError, jwt
from app.config import get_settings

FIREBASE_CERTS_URL = (
    "https://www.googleapis.com/robot/v1/metadata/x509/"
    "securetoken@system.gserviceaccount.com"
)

_certs_cache: Tuple[float, Dict[str, str]] = (0.0, {})


class FirebaseAuthConfigurationError(RuntimeError):
    """Raised when FIREBASE_PROJECT_ID is not configured on the backend."""


class FirebaseAuthVerificationError(RuntimeError):
    """Raised when a Firebase ID token is invalid, expired, or unverified."""


def _parse_cache_max_age(cache_control: str) -> int:
    match = re.search(r"max-age=(\d+)", cache_control or "", flags=re.IGNORECASE)
    if match:
        return max(60, int(match.group(1)))
    return 3600


def _get_firebase_public_certs(force_refresh: bool = False) -> Dict[str, str]:
    global _certs_cache
    now = time.time()
    expires_at, certs = _certs_cache
    if not force_refresh and certs and now < expires_at:
        return certs

    try:
        response = httpx.get(FIREBASE_CERTS_URL, timeout=10)
        response.raise_for_status()
        fetched = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise FirebaseAuthVerificationError("Could not fetch Google Firebase public keys.") from exc

    if not isinstance(fetched, dict) or not fetched:
        raise FirebaseAuthVerificationError("Google Firebase public key list is empty.")

    max_age = _parse_cache_max_age(response.headers.get("Cache-Control", ""))
    _certs_cache = (now + max_age, {str(k): str(v) for k, v in fetched.items()})
    return _certs_cache[1]


def verify_firebase_id_token(id_token: str) -> Dict[str, Any]:
    """Verify a Firebase Phone Auth ID token (RS256, audience, issuer, expiry, phone)."""
    project_id = get_settings().firebase_project_id.strip()
    if not project_id:
        raise FirebaseAuthConfigurationError(
            "Firebase Auth is not configured on the server. Set FIREBASE_PROJECT_ID in server/.env."
        )

    try:
        header = jwt.get_unverified_header(id_token)
    except JWTError as exc:
        raise FirebaseAuthVerificationError("Invalid Firebase ID token header.") from exc

    kid = header.get("kid")
    if not kid or header.get("alg") != "RS256":
        raise FirebaseAuthVerificationError("Unsupported Firebase ID token signature header.")

    certs = _get_firebase_public_certs(force_refresh=False)
    pem_cert = certs.get(kid)
    if not pem_cert:
        certs = _get_firebase_public_certs(force_refresh=True)
        pem_cert = certs.get(kid)
    if not pem_cert:
        raise FirebaseAuthVerificationError("Unknown Firebase signing key.")

    try:
        public_key = x509.load_pem_x509_certificate(pem_cert.encode("utf-8")).public_key()
        claims = jwt.decode(
            id_token,
            public_key,
            algorithms=["RS256"],
            audience=project_id,
            issuer=f"https://securetoken.google.com/{project_id}",
        )
    except (JWTError, ValueError) as exc:
        raise FirebaseAuthVerificationError("Firebase ID token is invalid or expired.") from exc

    sub = str(claims.get("sub") or "").strip()
    phone_number = str(claims.get("phone_number") or "").strip()
    if not sub or not phone_number:
        raise FirebaseAuthVerificationError("Firebase token does not contain a verified phone number.")
    return claims
