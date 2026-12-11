"""
KiranaMind AI — Multi-Modal AI Parser & Store Copilot
Handles Voice-to-Bill parsing (Hindi/Hinglish/English), Wholesaler Invoice OCR,
Handwritten Khata parsing, and Conversational Q&A Store Assistant.
"""

import base64
import json
import re
from datetime import date, datetime, timedelta
from typing import Dict, Any, List, Optional, Tuple
from sqlalchemy.orm import Session
import httpx
from pydantic import ValidationError
from app.config import get_settings
from app.models import Product, Customer, Sale, Supplier, Expense
from app.schemas import BillScanResponse, KhataScanResponse
from app.services.intelligence import get_dead_stock_products, utcnow_naive

NUM_WORDS = {
    "ek": 1.0, "ik": 1.0, "one": 1.0, "a": 1.0,
    "do": 2.0, "two": 2.0,
    "teen": 3.0, "three": 3.0,
    "char": 4.0, "chaar": 4.0, "four": 4.0,
    "paanch": 5.0, "panch": 5.0, "five": 5.0,
    "che": 6.0, "chhah": 6.0, "six": 6.0,
    "saat": 7.0, "seven": 7.0,
    "aath": 8.0, "eight": 8.0,
    "nau": 9.0, "nine": 9.0,
    "das": 10.0, "ten": 10.0,
    "half": 0.5, "aadha": 0.5, "adha": 0.5,
}

HINGLISH_ALIASES = {
    "tel": "oil",
    "cheeni": "sugar",
    "chini": "sugar",
    "namak": "salt",
    "doodh": "milk",
    "dudh": "milk",
    "aata": "atta",
    "chai": "tea",
    "sabun": "soap",
    "biskut": "biscuit",
    "biscuits": "biscuit",
    "noodles": "noodle",
    "dahi": "butter",
    "makhan": "butter",
    # Hindi / Marathi product and command words. These are normalised before
    # matching against the shop's catalogue, whose product names are commonly
    # stored in English or Hinglish.
    "तेल": "oil", "नमक": "salt", "चीनी": "sugar", "चावल": "rice",
    "आटा": "atta", "दूध": "milk", "साबुन": "soap", "बिस्कुट": "biscuit",
    "तेल": "oil", "मीठ": "salt", "साखर": "sugar", "तांदूळ": "rice",
    "पीठ": "atta", "दूध": "milk", "साबण": "soap",
}

INDIC_REPLACEMENTS = {
    "एक": "one", "दो": "two", "तीन": "three", "चार": "four", "पांच": "five", "पाँच": "five",
    "छह": "six", "सात": "seven", "आठ": "eight", "नौ": "nine", "दस": "ten", "आधा": "half",
    "एक": "one", "दोन": "two", "तीन": "three", "चार": "four", "पाच": "five",
    "सहा": "six", "सात": "seven", "आठ": "eight", "नऊ": "nine", "दहा": "ten", "अर्धा": "half",
    "उधार": "udhaar", "उधारी": "udhaar", "बाकी": "baaki", "नकद": "cash", "रोख": "cash",
    "और": "and", "आणि": "and", "में": "mein", "ला": "ko", "को": "ko",
    "पैकेट": "packet", "पॅकेट": "packet", "किलो": "kilo", "लीटर": "ltr",
    "बिक्री": "sales", "विक्री": "sales", "स्टॉक": "stock", "साठा": "stock",
    "खाता": "khata", "खाते": "khata", "समाप्त": "khatam", "संपला": "khatam",
    "एक्सपायरी": "expiry", "कालबाह्य": "expiry",
}
INDIC_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

UNIT_TOKENS = {
    "kg", "kilo", "gm", "g", "pkt", "packet", "packets",
    "pcs", "pc", "piece", "bottle", "bottles", "ltr", "l", "ml", "bag", "jar",
}

FILLER_WORDS = {
    "ko", "ji", "bhai", "aur", "and", "mein", "me", "dena", "de", "do",
    "chahiye", "udhaar", "udhar", "cash", "upi", "nagad", "credit", "khata",
    "baaki", "phonepe", "gpay", "paytm", "online", "walk-in",
    "item", "items", "product", "products",
}


class VisionConfigurationError(RuntimeError):
    """Raised when the selected document-vision provider is not configured."""


class VisionRequestError(RuntimeError):
    """Raised when a vision provider cannot return a usable structured response."""


def _extract_json(text: str) -> Dict[str, Any]:
    """Read a JSON object even when a model encloses it in a Markdown fence."""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE)
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise VisionRequestError("The vision model returned invalid JSON. Please retry with a clearer image.") from exc
    if not isinstance(parsed, dict):
        raise VisionRequestError("The vision model returned an unexpected response format.")
    return parsed


def _call_gemini_json(
    parts: List[Dict[str, Any]],
    *,
    timeout_seconds: Optional[int] = None,
    missing_key_message: str = "Gemini AI is not configured. Set GEMINI_API_KEY in server/.env and restart the API.",
    error_message: str = "Gemini request failed. Check network connectivity and try again.",
) -> Dict[str, Any]:
    """Send a structured JSON request to the configured Gemini model."""
    settings = get_settings()
    if not settings.gemini_api_key:
        raise VisionConfigurationError(missing_key_message)

    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    timeout = timeout_seconds or settings.gemini_timeout_seconds
    try:
        response = httpx.post(
            url,
            params={"key": settings.gemini_api_key},
            json=payload,
            timeout=timeout,
        )
        response.raise_for_status()
        body = response.json()
        text = body["candidates"][0]["content"]["parts"][0]["text"]
    except httpx.HTTPStatusError as exc:
        # Do not surface Google's raw response: it can be confusing and may
        # include implementation details.  These messages tell the shop owner
        # what to do while keeping credentials private.
        status_code = exc.response.status_code
        if status_code in {401, 403}:
            detail = "Gemini rejected the API configuration. Check GEMINI_API_KEY and the enabled Generative Language API."
        elif status_code == 429:
            detail = "Gemini request limit reached. Wait a minute, then try scanning again."
        elif status_code == 400:
            detail = "Gemini could not accept this image. Upload a clear JPG, PNG, or WebP photo with the full khata page visible."
        elif status_code >= 500:
            detail = "Gemini is temporarily unavailable. Please retry the scan in a moment."
        else:
            detail = error_message
        raise VisionRequestError(detail) from exc
    except httpx.TimeoutException as exc:
        raise VisionRequestError("Gemini took too long to respond. Check your internet connection and retry the scan.") from exc
    except httpx.RequestError as exc:
        raise VisionRequestError("Could not reach Gemini. Check your internet connection and retry the scan.") from exc
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        # Gemini can finish with no text when it cannot interpret a blurry or
        # incomplete page.  This is distinct from a failed network request.
        raise VisionRequestError("Gemini did not return readable text. Retake the photo in good light, with all handwritten rows in focus.") from exc
    return _extract_json(text)


def _read_gemini_json(image_bytes: bytes, mime_type: str, prompt: str) -> Dict[str, Any]:
    """Send one image to Gemini and request a strict JSON document response."""
    return _call_gemini_json(
        [
            {"text": prompt},
            {"inline_data": {"mime_type": mime_type, "data": base64.b64encode(image_bytes).decode("ascii")}},
        ],
        missing_key_message="Gemini OCR is not configured. Set GEMINI_API_KEY in server/.env and restart the API.",
        error_message="Gemini could not read this image. Check the image and try again.",
    )


def _read_ollama_json(image_bytes: bytes, mime_type: str, prompt: str) -> Dict[str, Any]:
    """Send one image to a local Ollama vision model and request JSON only."""
    settings = get_settings()
    if not settings.ollama_model.strip():
        raise VisionConfigurationError("Ollama OCR is not configured. Set OLLAMA_MODEL and restart the API.")

    payload = {
        "model": settings.ollama_model,
        "messages": [{
            "role": "user",
            "content": prompt,
            "images": [base64.b64encode(image_bytes).decode("ascii")],
        }],
        "format": "json",
        "stream": False,
        "think": False,
        "options": {"temperature": 0},
    }
    url = f"{settings.ollama_base_url.rstrip('/')}/api/chat"
    try:
        response = httpx.post(url, json=payload, timeout=settings.ollama_timeout_seconds)
        response.raise_for_status()
        text = response.json()["message"]["content"]
    except httpx.TimeoutException as exc:
        raise VisionRequestError(
            "Local Ollama did not respond before the configured timeout. The first request can take longer while the model loads."
        ) from exc
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
        raise VisionRequestError(
            "Local Ollama could not read this image. Start Ollama, make sure the vision model is installed, and retry."
        ) from exc
    return _extract_json(text)


def _read_vision_json(image_bytes: bytes, mime_type: str, prompt: str) -> Dict[str, Any]:
    """Use the configured vision provider without changing the OCR contract."""
    provider = get_settings().ai_provider.lower()
    if provider == "ollama":
        return _read_ollama_json(image_bytes, mime_type, prompt)
    return _read_gemini_json(image_bytes, mime_type, prompt)


def get_ai_runtime_status() -> Dict[str, Any]:
    """Return safe, actionable status for the configured AI runtime."""
    settings = get_settings()
    provider = settings.ai_provider.lower()
    if provider == "gemini":
        return {
            "provider": "gemini",
            "model": settings.gemini_model,
            "local": False,
            "configured": bool(settings.gemini_api_key),
            "runtime_available": bool(settings.gemini_api_key),
            "model_available": None,
        }

    model_name = settings.ollama_model.strip()
    status = {
        "provider": "ollama",
        "model": model_name,
        "local": True,
        "configured": bool(model_name),
        "runtime_available": False,
        "model_available": False,
    }
    if not model_name:
        return status

    try:
        response = httpx.get(
            f"{settings.ollama_base_url.rstrip('/')}/api/tags",
            timeout=min(settings.ollama_timeout_seconds, 3),
        )
        response.raise_for_status()
        installed_models = [str(item.get("name", "")) for item in response.json().get("models", [])]
    except (httpx.HTTPError, TypeError, ValueError):
        return status

    requested_base = model_name.split(":", 1)[0]
    status["runtime_available"] = True
    status["model_available"] = any(
        candidate == model_name or candidate.split(":", 1)[0] == requested_base
        for candidate in installed_models
    )
    return status


def _clean_tokens(text: str) -> List[str]:
    cleaned = re.sub(r"[()\[\],.\-_/]+", " ", text.lower())
    raw_tokens = [t for t in cleaned.split() if t]
    return [HINGLISH_ALIASES.get(t, t) for t in raw_tokens]


def _normalize_indic_text(text: str) -> str:
    """Normalise Hindi/Marathi digits and commonly spoken retail vocabulary."""
    normalized = text.lower().translate(INDIC_DIGITS)
    for source, target in INDIC_REPLACEMENTS.items():
        normalized = re.sub(re.escape(source), target, normalized)
    return normalized


def _detect_customer(text_lower: str, customers: List[Customer]) -> Tuple[Optional[Customer], str, str]:
    """
    Detect customer from transcript and return (customer_obj, customer_name, remaining_text).
    """
    # 1. Exact full name match (longest first)
    for c in sorted(customers, key=lambda x: len(x.name), reverse=True):
        c_lower = c.name.lower()
        if re.search(rf"\b{re.escape(c_lower)}\b", text_lower):
            remaining = re.sub(rf"\b{re.escape(c_lower)}\b", " ", text_lower, count=1)
            return c, c.name, remaining

    # 2. First name match when unambiguous (e.g. "Rahul ko ...")
    words = re.findall(r"[a-z]+", text_lower)
    if words:
        first_word = words[0]
        if first_word not in NUM_WORDS and first_word not in UNIT_TOKENS and first_word not in FILLER_WORDS:
            first_name_matches = [
                c for c in customers if c.name.lower().split()[0] == first_word
            ]
            if len(first_name_matches) == 1:
                c = first_name_matches[0]
                remaining = re.sub(rf"\b{re.escape(first_word)}\b", " ", text_lower, count=1)
                return c, c.name, remaining

    # 3. Pattern "<Name> [Surname] ko/ji/bhai" or "<First> <Last> <qty> ..."
    name_match = re.match(
        r"^\s*([a-z]+(?:\s+[a-z]+)?)\s+(?:ko|ji|bhai)\b",
        text_lower,
    )
    if name_match:
        cand = name_match.group(1).strip()
        cand_words = cand.split()
        if cand_words[0] not in NUM_WORDS and cand_words[0] not in FILLER_WORDS:
            remaining = text_lower[name_match.end():]
            return None, " ".join(w.capitalize() for w in cand_words), remaining

    # 4. Pattern "<First> <Last> <number>" (e.g. "Anita Gupta 2 packet Kurkure...")
    lead_pair = re.match(r"^\s*([a-z]+)\s+([a-z]+)\s+(?=\d|\b(?:" + "|".join(NUM_WORDS.keys()) + r")\b)", text_lower)
    if lead_pair:
        w1, w2 = lead_pair.group(1), lead_pair.group(2)
        if w1 not in NUM_WORDS and w1 not in FILLER_WORDS and w2 not in UNIT_TOKENS and w2 not in FILLER_WORDS:
            remaining = text_lower[lead_pair.end():]
            return None, f"{w1.capitalize()} {w2.capitalize()}", remaining

    return None, "Walk-in Customer", text_lower


def _split_into_clauses(text: str) -> List[str]:
    # Strip trailing/leading payment and connector words
    cleaned = re.sub(r"\b(udhaar|udhar|baaki|credit|khata|upi|phonepe|gpay|paytm|online|cash|nagad|mein|me|dena|ko|ji|bhai)\b", " ", text)
    # Split by 'aur', 'and', ',', '+', '&'
    parts = re.split(r"\b(?:aur|and)\b|[,+&]", cleaned)
    clauses: List[str] = []
    num_word_pat = "|".join(NUM_WORDS.keys())
    for part in parts:
        part = part.strip()
        if not part:
            continue
        # Also split if two quantities appear back-to-back in one phrase (e.g. "2 parle-g 1 maggi")
        subparts = re.split(
            rf"(?<!^)\s+(?=(?:\d+(?:\.\d+)?|\b(?:{num_word_pat})\b)\s+(?:(?:{'|'.join(UNIT_TOKENS)})\s+)?[a-z])",
            part,
        )
        for sp in subparts:
            sp = sp.strip()
            if sp:
                clauses.append(sp)
    return clauses


def _extract_qty_and_unit(clause: str, default_unit: str) -> Tuple[float, str]:
    # Numeric quantity: "2 packet ...", "1.5 kg ...", "2 ..."
    num_match = re.search(
        r"\b(\d+(?:\.\d+)?)\s*(kg|kilo|gm|g|pkt|packet|packets|pcs|pc|bottle|bottles|ltr|l|ml|bag|jar)?\b",
        clause,
    )
    if num_match:
        qty = float(num_match.group(1))
        unit = num_match.group(2) or default_unit
        unit = {"packets": "pkt", "packet": "pkt", "bottles": "bottle", "kilo": "kg"}.get(unit, unit)
        return qty, unit

    # Word quantity: "ek", "do", "teen", "aadha"
    tokens = _clean_tokens(clause)
    for idx, tok in enumerate(tokens):
        if tok in NUM_WORDS:
            qty = NUM_WORDS[tok]
            unit = default_unit
            if idx + 1 < len(tokens) and tokens[idx + 1] in UNIT_TOKENS:
                u = tokens[idx + 1]
                unit = {"packets": "pkt", "packet": "pkt", "bottles": "bottle", "kilo": "kg"}.get(u, u)
            return qty, unit

    return 1.0, default_unit


def _score_product(clause_tokens: List[str], clause_text: str, product: Product) -> float:
    p_tokens = [
        t for t in _clean_tokens(product.name)
        if t not in UNIT_TOKENS and not re.fullmatch(r"\d+(?:g|kg|ml|l)?", t) and len(t) > 1
    ]
    if not p_tokens:
        return 0.0

    content_tokens = [
        t for t in clause_tokens
        if t not in NUM_WORDS and t not in UNIT_TOKENS and t not in FILLER_WORDS
        and not re.fullmatch(r"\d+(?:\.\d+)?", t)
    ]
    if not content_tokens:
        return 0.0

    # Normalize full product base name without unit parentheticals
    p_base = re.sub(r"\([^)]*\)", "", product.name.lower()).strip()
    if p_base and p_base in clause_text:
        return 100.0 + len(p_base)

    matched = 0
    brand_match = False
    for ct in content_tokens:
        for idx, pt in enumerate(p_tokens):
            if ct == pt or (len(ct) >= 4 and (ct in pt or pt in ct)):
                matched += 1
                if idx == 0:
                    brand_match = True
                break

    if matched == 0:
        return 0.0

    # Score rewards higher proportion of matched tokens and brand match, slightly prefers concise names
    coverage = matched / len(p_tokens)
    score = (matched * 20.0) + (coverage * 15.0) + (10.0 if brand_match else 0.0) - (len(p_tokens) * 0.5)
    return score


def parse_voice_to_bill(transcript: str, db: Session, owner_id: Optional[int] = None) -> Dict[str, Any]:
    """
    Parses natural spoken voice transcripts (Hindi, Hinglish, English) into
    structured bill line items, payment mode, customer, and totals.
    """
    text_lower = _normalize_indic_text(transcript.strip())

    # 1. Detect Payment Mode
    payment_mode = "Cash"
    if re.search(r"\b(udhaar|udhar|baaki|credit|khata)\b", text_lower):
        payment_mode = "Udhaar"
    elif re.search(r"\b(upi|phonepe|gpay|paytm|online)\b", text_lower):
        payment_mode = "UPI"
    elif re.search(r"\b(cash|nagad)\b", text_lower):
        payment_mode = "Cash"

    # 2. Detect Customer Name
    customer_query = db.query(Customer)
    product_query = db.query(Product)
    if owner_id is not None:
        customer_query = customer_query.filter(Customer.owner_id == owner_id)
        product_query = product_query.filter(Product.owner_id == owner_id)
    customers = customer_query.all()
    detected_customer, customer_name, item_text = _detect_customer(text_lower, customers)

    # 3. Clause-based Product Matching against Inventory
    products = product_query.all()
    clauses = _split_into_clauses(item_text)
    if not clauses:
        clauses = [item_text]

    aggregated_items: Dict[int, Dict[str, Any]] = {}
    for clause in clauses:
        clause_tokens = _clean_tokens(clause)
        best_product: Optional[Product] = None
        best_score = 0.0

        for p in products:
            score = _score_product(clause_tokens, clause, p)
            if score > best_score:
                best_score = score
                best_product = p

        if best_product and best_score >= 15.0:
            qty, unit = _extract_qty_and_unit(clause, best_product.unit or "pcs")
            if best_product.id in aggregated_items:
                aggregated_items[best_product.id]["quantity"] += qty
                aggregated_items[best_product.id]["subtotal"] = round(
                    aggregated_items[best_product.id]["quantity"] * best_product.sell_price, 2
                )
            else:
                aggregated_items[best_product.id] = {
                    "product_id": best_product.id,
                    "product_name": best_product.name,
                    "quantity": qty,
                    "unit": unit,
                    "unit_price": best_product.sell_price,
                    "subtotal": round(qty * best_product.sell_price, 2),
                }

    parsed_items = list(aggregated_items.values())

    # If rule-based parsing could not match any store item and Gemini cloud AI is active,
    # attempt catalog-grounded NLU resolution without ever inventing prices.
    settings = get_settings()
    if not parsed_items and products and settings.ai_provider.lower() == "gemini" and settings.gemini_api_key:
        gemini_match = _gemini_voice_match(transcript, products, customers, payment_mode)
        if gemini_match:
            parsed_items = gemini_match["items"]
            if gemini_match.get("customer_id"):
                detected_customer = gemini_match["customer_obj"]
                customer_name = detected_customer.name
            elif gemini_match.get("customer_name"):
                customer_name = gemini_match["customer_name"]
            if gemini_match.get("payment_mode") in {"Cash", "UPI", "Udhaar"}:
                payment_mode = gemini_match["payment_mode"]

    # Do not invent a product or price when the transcript cannot be matched to
    # the store catalog. The caller can ask the owner to select an item manually.
    confidence = 0.94 if parsed_items else 0.0
    total_amount = round(sum(item["subtotal"] for item in parsed_items), 2)

    return {
        "original_text": transcript,
        "customer_name": customer_name,
        "customer_id": detected_customer.id if detected_customer else None,
        "payment_mode": payment_mode,
        "items": parsed_items,
        "total_amount": total_amount,
        "confidence_score": confidence,
    }


def _gemini_voice_match(
    transcript: str,
    products: List[Product],
    customers: List[Customer],
    default_payment_mode: str,
) -> Optional[Dict[str, Any]]:
    """Use Gemini to match natural Indian voice orders strictly to known DB products."""
    catalog = [
        {"id": p.id, "name": p.name, "unit": p.unit or "pcs"}
        for p in products[:120]
    ]
    customer_list = [{"id": c.id, "name": c.name} for c in customers[:80]]
    prompt = f"""
You parse spoken Indian kirana shop orders (Hindi, Hinglish, Marathi, English).
Match items ONLY to product IDs from the provided store catalog. NEVER invent new products or prices.
If a spoken item does not clearly match a catalog product, omit it.
Catalog: {json.dumps(catalog, ensure_ascii=False)}
Customers: {json.dumps(customer_list, ensure_ascii=False)}
Spoken order: {transcript!r}

Return JSON only:
{{"customer_id": number or null, "customer_name": string or "Walk-in Customer", "payment_mode": "Cash"|"UPI"|"Udhaar", "items": [{{"product_id": number, "quantity": positive number, "unit": string}}]}}
Default payment_mode to {default_payment_mode!r} unless clearly specified otherwise.
"""
    try:
        parsed = _call_gemini_json([{"text": prompt}], timeout_seconds=10)
    except (VisionConfigurationError, VisionRequestError):
        return None

    products_by_id = {p.id: p for p in products}
    customers_by_id = {c.id: c for c in customers}
    aggregated: Dict[int, Dict[str, Any]] = {}
    for raw_item in parsed.get("items") or []:
        if not isinstance(raw_item, dict):
            continue
        prod = products_by_id.get(raw_item.get("product_id"))
        try:
            qty = float(raw_item.get("quantity") or 0)
        except (TypeError, ValueError):
            qty = 0.0
        if not prod or qty <= 0:
            continue
        unit = str(raw_item.get("unit") or prod.unit or "pcs").strip() or (prod.unit or "pcs")
        if prod.id in aggregated:
            aggregated[prod.id]["quantity"] = round(aggregated[prod.id]["quantity"] + qty, 2)
            aggregated[prod.id]["subtotal"] = round(aggregated[prod.id]["quantity"] * prod.sell_price, 2)
        else:
            aggregated[prod.id] = {
                "product_id": prod.id,
                "product_name": prod.name,
                "quantity": round(qty, 2),
                "unit": unit,
                "unit_price": prod.sell_price,
                "subtotal": round(qty * prod.sell_price, 2),
            }

    if not aggregated:
        return None
    cust_obj = customers_by_id.get(parsed.get("customer_id"))
    raw_cust_name = str(parsed.get("customer_name") or "").strip() or "Walk-in Customer"
    return {
        "items": list(aggregated.values()),
        "customer_obj": cust_obj,
        "customer_id": cust_obj.id if cust_obj else None,
        "customer_name": cust_obj.name if cust_obj else raw_cust_name,
        "payment_mode": parsed.get("payment_mode") if parsed.get("payment_mode") in {"Cash", "UPI", "Udhaar"} else default_payment_mode,
    }


def transcribe_audio_with_gemini(audio_bytes: bytes, mime_type: str, language: str = "hinglish") -> str:
    """Transcribe a voice billing audio clip using Gemini multimodal audio understanding."""
    settings = get_settings()
    if settings.ai_provider.lower() != "gemini":
        raise VisionConfigurationError("Cloud audio transcription requires AI_PROVIDER=gemini.")
    prompt = (
        f"Transcribe this Indian kirana customer/shopkeeper voice order (preferred language context: {language}). "
        "Preserve product names, numbers, units (kg, packet, ltr), and payment terms (cash, UPI, udhaar). "
        'Return JSON only: {"transcript": "..."}.'
    )
    parsed = _call_gemini_json(
        [
            {"text": prompt},
            {"inline_data": {"mime_type": mime_type, "data": base64.b64encode(audio_bytes).decode("ascii")}},
        ],
        error_message="Gemini could not transcribe this audio clip. Please try speaking again.",
    )
    return str(parsed.get("transcript") or "").strip()


def parse_wholesaler_bill(image_bytes: bytes, mime_type: str) -> Dict[str, Any]:
    """Extract a wholesaler invoice from an uploaded image with Gemini Vision."""
    result = _read_vision_json(image_bytes, mime_type, """
    You are an OCR extraction system, not a shopping assistant. Read only text and
numbers that are visibly present in this Indian wholesaler invoice. Never use
general knowledge to guess brands, prices, quantities, categories, supplier, or
totals. Never reuse data from another invoice.

Return JSON only, with exactly these fields:
supplier_name (string), bill_number (string), bill_date (YYYY-MM-DD string or empty),
items (array), total_amount (number), status ("success"). Each item must have
product_name (string), quantity (number), unit (string), cost_price (number),
mrp (number), total (number), and category (string). Include an item only when
its product name and quantity are clearly readable on the same visible line.
Use an empty string for unreadable text and 0 for unreadable numbers. If this is
not a readable invoice, or no line item is clear, return items as [] and
status as "needs_review". Do not add example items or plausible values.
""")
    result.setdefault("supplier_name", "")
    result.setdefault("bill_number", "")
    result.setdefault("bill_date", "")
    result.setdefault("items", [])
    result.setdefault("total_amount", 0)
    result["status"] = result.get("status") if result.get("status") in {"success", "needs_review"} else "needs_review"
    try:
        return BillScanResponse.model_validate(result).model_dump()
    except ValidationError as exc:
        raise VisionRequestError("The vision model returned incomplete invoice data. Please retry with a clearer image.") from exc


def parse_khata_sheet(image_bytes: bytes, mime_type: str) -> Dict[str, Any]:
    """Extract handwritten ledger lines from an uploaded khata image with Gemini Vision."""
    result = _read_vision_json(image_bytes, mime_type, """
    You are an OCR extraction system. Read only handwriting that is visibly present
in this Indian khata/udhaar ledger. Never infer a customer, amount, payment type,
or note from general knowledge or from a typical ledger.

Return JSON only with fields
entries (array), total_given (number), total_received (number), status ("success").
Each entry must include customer_name (string), amount (positive number), note
(string), and type (exactly GIVEN for credit given or RECEIVED for payment).
Include an entry only when both customer_name and amount are clearly visible.
Exclude uncertain lines. If no entry is readable, return entries as [] and status
as "needs_review". Do not add example entries or plausible values.
""")
    result["entries"] = result.get("entries") or []
    result.setdefault("total_given", 0)
    result.setdefault("total_received", 0)
    result["status"] = result.get("status") if result.get("status") in {"success", "needs_review"} else "needs_review"
    try:
        validated = KhataScanResponse.model_validate(result)
    except ValidationError as exc:
        raise VisionRequestError("The vision model returned incomplete khata data. Please retry with a clearer image.") from exc

    parsed = validated.model_dump()
    parsed["total_given"] = round(sum(entry["amount"] for entry in parsed["entries"] if entry["type"] == "GIVEN"), 2)
    parsed["total_received"] = round(sum(entry["amount"] for entry in parsed["entries"] if entry["type"] == "RECEIVED"), 2)
    return parsed


def _build_store_context(db: Session, owner_id: Optional[int]) -> Dict[str, Any]:
    """Gather live owner-scoped SQL store metrics for Copilot answers."""
    now = utcnow_naive()
    today = date.today()
    today_start = datetime(now.year, now.month, now.day)

    product_query = db.query(Product)
    customer_query = db.query(Customer)
    sale_query = db.query(Sale).filter(Sale.is_returned == False)
    supplier_query = db.query(Supplier)
    expense_query = db.query(Expense)
    if owner_id is not None:
        product_query = product_query.filter(Product.owner_id == owner_id)
        customer_query = customer_query.filter(Customer.owner_id == owner_id)
        sale_query = sale_query.filter(Sale.owner_id == owner_id)
        supplier_query = supplier_query.filter(Supplier.owner_id == owner_id)
        expense_query = expense_query.filter(Expense.owner_id == owner_id)

    products = product_query.all()
    customers = customer_query.all()
    sales = sale_query.all()
    suppliers = supplier_query.all()
    expenses = expense_query.all()

    expiring = sorted(
        [
            {
                "name": p.name,
                "stock": p.stock,
                "unit": p.unit,
                "days_left": (p.expiry_date - today).days,
                "capital_at_risk": round(p.stock * p.cost_price, 2),
            }
            for p in products
            if p.stock > 0 and p.expiry_date and (p.expiry_date - today).days <= 15
        ],
        key=lambda item: item["days_left"],
    )
    low_stock = [
        {"name": p.name, "stock": p.stock, "unit": p.unit, "min_stock": p.min_stock}
        for p in products
        if p.stock <= p.min_stock
    ]
    dead_stock = [
        {"name": item["product"].name, "stock": item["product"].stock, "capital_locked": item["capital"]}
        for item in get_dead_stock_products(db, products=products, now=now, owner_id=owner_id)
    ]

    total_pending_udhaar = round(sum(c.pending_amount for c in customers), 2)
    top_debtors = [
        {"name": c.name, "pending_amount": round(c.pending_amount, 2), "trust_tier": c.trust_tier}
        for c in sorted(customers, key=lambda x: x.pending_amount, reverse=True)[:5]
        if c.pending_amount > 0
    ]

    today_sales = [s for s in sales if s.created_at and s.created_at >= today_start]
    today_revenue = round(sum(s.total_amount for s in today_sales), 2)
    total_revenue = round(sum(s.total_amount for s in sales), 2)
    supplier_dues = round(sum(max(0.0, float(s.pending_amount or 0.0)) for s in suppliers), 2)
    operating_expenses = round(sum(float(e.amount or 0.0) for e in expenses), 2)

    return {
        "total_products": len(products),
        "expiring_soon": expiring[:8],
        "low_stock": low_stock[:8],
        "dead_stock": dead_stock[:8],
        "total_pending_udhaar": total_pending_udhaar,
        "top_debtors": top_debtors,
        "today_revenue": today_revenue,
        "today_orders": len(today_sales),
        "total_revenue": total_revenue,
        "total_orders": len(sales),
        "supplier_dues": supplier_dues,
        "operating_expenses": operating_expenses,
    }


def _rule_based_store_query(query: str, context: Dict[str, Any]) -> Dict[str, Any]:
    """Deterministic SQL-backed fallback when cloud LLM is offline or unavailable."""
    q_lower = _normalize_indic_text(query.strip())

    # 1. Expiry
    if re.search(r"\b(expiry|expire|expired|kharab)\b", q_lower):
        expiring = context["expiring_soon"]
        names = ", ".join(item["name"] for item in expiring[:4]) if expiring else "koi item nahi"
        return {
            "reply": f"{len(expiring)} products agle 15 dino me expire hone wale ya expired hain ({names}). Inhe discount shelf ya bundle offer par laga kar capital save karein.",
            "suggested_actions": ["View Expiry Alerts", "Apply 20% Bundle Discount"],
            "data_snapshot": {"expiring_count": len(expiring)},
        }

    # 2. Dead stock or low stock (checked before khata so "khatam" never collides with "khata")
    if re.search(r"\b(dead\s*stock|low\s*stock|stock|khatam|reorder|out\s*of\s*stock)\b", q_lower):
        low_stock = context["low_stock"]
        dead_stock = context["dead_stock"]
        names = ", ".join(f"{item['name']} ({item['stock']} {item['unit']})" for item in low_stock[:4]) or "None"
        return {
            "reply": f"{len(low_stock)} items low stock par hain ({names}) aur {len(dead_stock)} items dead stock me hain. Reorder list use karke stock update karein.",
            "suggested_actions": ["Generate Reorder List", "Go to Inventory"],
            "data_snapshot": {"low_stock_count": len(low_stock), "dead_stock_count": len(dead_stock)},
        }

    # 3. Udhaar / Khata
    if re.search(r"\b(udhaar|udhar|khata|baaki|pending|debt|credit)\b", q_lower):
        top_debtors = context["top_debtors"]
        debtor_names = ", ".join(f"{c['name']} (₹{c['pending_amount']:,.0f})" for c in top_debtors[:3]) or "koi pending nahi"
        return {
            "reply": f"Kul pending udhaar ₹{context['total_pending_udhaar']:,.2f} hai. Sabse zyada baaki: {debtor_names}. Kya main inko WhatsApp reminder bhejoon?",
            "suggested_actions": ["Send Reminders", "Open Khata Book"],
            "data_snapshot": {"total_pending": context["total_pending_udhaar"], "top_debtors": [c["name"] for c in top_debtors[:3]]},
        }

    # 4. Supplier dues / Expenses / Profit-Loss
    if re.search(r"\b(profit|loss|munafa|kharcha|expense|expenses|supplier|wholesaler)\b", q_lower):
        return {
            "reply": (
                f"Kul bikri ₹{context['total_revenue']:,.2f}, operating expenses ₹{context['operating_expenses']:,.2f}, "
                f"aur pending supplier dues ₹{context['supplier_dues']:,.2f} hain."
            ),
            "suggested_actions": ["Open Operations", "View P&L Report"],
            "data_snapshot": {
                "total_revenue": context["total_revenue"],
                "operating_expenses": context["operating_expenses"],
                "supplier_dues": context["supplier_dues"],
            },
        }

    # 5. Total sales / Today's sales
    if re.search(r"\b(sale|sales|bikri|revenue|kamai|aaj|bill|bills|earning)\b", q_lower):
        return {
            "reply": f"Aaj ki bikri ₹{context['today_revenue']:,.2f} ({context['today_orders']} bills) hai, aur kul recorded bikri ₹{context['total_revenue']:,.2f} ({context['total_orders']} bills) hai.",
            "suggested_actions": ["View Sales History", "Download Day Report"],
            "data_snapshot": {
                "today_revenue": context["today_revenue"],
                "total_revenue": context["total_revenue"],
                "orders": context["total_orders"],
            },
        }

    return {
        "reply": f"Aapka sawal '{query}' samjha gaya. KiranaMind AI aapki dukan ka data analyse kar raha hai. Aap sales, expiry, udhaar, kharcha, ya dead stock ke bare me kuch bhi pooch sakte hain.",
        "suggested_actions": ["Aaj ki bikri?", "Kitna udhaar baaki hai?", "Kaunsa stock khatam ho raha hai?"],
        "data_snapshot": {},
    }


def answer_store_query(
    query: str,
    db: Session,
    owner_id: Optional[int] = None,
    conversation_history: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """
    Natural Language Business Copilot: uses live owner-scoped store context with
    Gemini when configured, and falls back deterministically if offline.
    """
    context = _build_store_context(db, owner_id)
    settings = get_settings()
    if settings.ai_provider.lower() == "gemini" and settings.gemini_api_key:
        recent_history = [
            {
                "role": str(turn.get("role", "user"))[:20],
                "content": str(turn.get("content", ""))[:500],
            }
            for turn in (conversation_history or [])[-6:]
            if isinstance(turn, dict) and turn.get("content")
        ]
        prompt = f"""
You are KiranaMind AI, a practical Indian kirana store assistant.
Answer the shopkeeper's question concisely (2-4 sentences) in the same language style (Hinglish, Hindi, or English).
Use ONLY numbers and entity names from store_context below. Never invent numbers, sales, customers, or products.
store_context: {json.dumps(context, ensure_ascii=False)}
recent_history: {json.dumps(recent_history, ensure_ascii=False)}
question: {query.strip()!r}

Return JSON only:
{{"reply": string, "suggested_actions": [up to 3 short button labels]}}
"""
        try:
            ai_res = _call_gemini_json([{"text": prompt}], timeout_seconds=12)
            reply = str(ai_res.get("reply") or "").strip()
            raw_actions = ai_res.get("suggested_actions") or []
            actions = [str(a).strip() for a in raw_actions if isinstance(a, str) and a.strip()][:3]
            if reply:
                return {
                    "reply": reply,
                    "suggested_actions": actions,
                    "data_snapshot": {
                        "today_revenue": context["today_revenue"],
                        "total_pending_udhaar": context["total_pending_udhaar"],
                        "low_stock_count": len(context["low_stock"]),
                        "expiring_count": len(context["expiring_soon"]),
                    },
                }
        except (VisionConfigurationError, VisionRequestError):
            pass

    return _rule_based_store_query(query, context)
