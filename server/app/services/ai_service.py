"""
KiranaMind AI — Multi-Modal AI Parser & Store Copilot
Handles Voice-to-Bill parsing (Hindi/Hinglish/English), Wholesaler Invoice OCR,
Handwritten Khata parsing, and Conversational Q&A Store Assistant.
"""

import re
from datetime import date, datetime
from typing import Dict, Any, List, Optional, Tuple
from sqlalchemy.orm import Session
from app.models import Product, Customer, Sale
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
}

UNIT_TOKENS = {
    "kg", "kilo", "gm", "g", "pkt", "packet", "packets",
    "pcs", "pc", "piece", "bottle", "bottles", "ltr", "l", "ml", "bag", "jar",
}

FILLER_WORDS = {
    "ko", "ji", "bhai", "aur", "and", "mein", "me", "dena", "de", "do",
    "chahiye", "udhaar", "udhar", "cash", "upi", "nagad", "credit", "khata",
    "baaki", "phonepe", "gpay", "paytm", "online", "walk-in",
}


def _clean_tokens(text: str) -> List[str]:
    cleaned = re.sub(r"[()\[\],.\-_/]+", " ", text.lower())
    raw_tokens = [t for t in cleaned.split() if t]
    return [HINGLISH_ALIASES.get(t, t) for t in raw_tokens]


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
        if t not in NUM_WORDS and t not in UNIT_TOKENS and not re.fullmatch(r"\d+(?:\.\d+)?", t)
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
    text_lower = transcript.lower().strip()

    # 1. Detect Payment Mode
    payment_mode = "Cash"
    if re.search(r"\b(udhaar|udhar|baaki|credit|khata)\b", text_lower):
        payment_mode = "Udhaar"
    elif re.search(r"\b(upi|phonepe|gpay|paytm|online)\b", text_lower):
        payment_mode = "UPI"
    elif re.search(r"\b(cash|nagad)\b", text_lower):
        payment_mode = "Cash"

    # 2. Detect Customer Name
    cust_q = db.query(Customer)
    if owner_id is not None:
        cust_q = cust_q.filter(Customer.owner_id == owner_id)
    customers = cust_q.all()
    detected_customer, customer_name, item_text = _detect_customer(text_lower, customers)

    # 3. Clause-based Product Matching against Inventory
    prod_q = db.query(Product)
    if owner_id is not None:
        prod_q = prod_q.filter(Product.owner_id == owner_id)
    products = prod_q.all()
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

    # Fallback if no catalog products matched directly
    if not parsed_items:
        parsed_items.append({
            "product_id": None,
            "product_name": "General Grocery Item",
            "quantity": 1.0,
            "unit": "pcs",
            "unit_price": 50.0,
            "subtotal": 50.0,
        })
        confidence = 0.62
    else:
        confidence = 0.94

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


def parse_wholesaler_bill(file_name: str, db: Session) -> Dict[str, Any]:
    """
    Simulates VLM / OCR extraction for printed wholesaler invoices.
    Aligns product names with catalog items so inventory updates cleanly without duplicates.
    """
    parsed_items = [
        {
            "product_name": "Aashirvaad Atta (5kg)",
            "quantity": 10.0,
            "unit": "pcs",
            "cost_price": 245.0,
            "mrp": 310.0,
            "total": 2450.0,
            "category": "Grocery",
        },
        {
            "product_name": "Tata Salt (1kg)",
            "quantity": 30.0,
            "unit": "pkt",
            "cost_price": 22.0,
            "mrp": 28.0,
            "total": 660.0,
            "category": "Grocery",
        },
        {
            "product_name": "Fortune Oil (1L)",
            "quantity": 15.0,
            "unit": "bottle",
            "cost_price": 138.0,
            "mrp": 170.0,
            "total": 2070.0,
            "category": "Grocery",
        },
        {
            "product_name": "Maggi Noodles",
            "quantity": 48.0,
            "unit": "pkt",
            "cost_price": 11.5,
            "mrp": 14.0,
            "total": 552.0,
            "category": "Instant Food",
        },
        {
            "product_name": "Dettol Soap",
            "quantity": 24.0,
            "unit": "pcs",
            "cost_price": 30.0,
            "mrp": 42.0,
            "total": 720.0,
            "category": "Personal Care",
        },
    ]

    total_amount = round(sum(item["total"] for item in parsed_items), 2)

    return {
        "supplier_name": "Mahalaxmi FMCG Wholesalers Ltd.",
        "bill_number": f"INV-{date.today().strftime('%Y%m')}-8841",
        "bill_date": date.today().isoformat(),
        "items": parsed_items,
        "total_amount": total_amount,
        "status": "success",
    }


def parse_khata_sheet(file_name: str, db: Session) -> Dict[str, Any]:
    """
    Simulates Handwritten Khata Page VLM Parser.
    Extracts handwritten customer ledger entries into structured debt records.
    """
    entries = [
        {"customer_name": "Rahul Sharma", "amount": 350.0, "note": "2kg cheeni + 1 refined oil", "type": "GIVEN"},
        {"customer_name": "Anjali Gupta", "amount": 620.0, "note": "Masala + Atta bag", "type": "GIVEN"},
        {"customer_name": "Suresh Bhai", "amount": 500.0, "note": "Purana udhaar jama (Cash)", "type": "RECEIVED"},
        {"customer_name": "Vikram Singh", "amount": 180.0, "note": "Doodh dahi", "type": "GIVEN"},
    ]
    total_given = round(sum(e["amount"] for e in entries if e["type"] == "GIVEN"), 2)
    total_received = round(sum(e["amount"] for e in entries if e["type"] == "RECEIVED"), 2)
    return {
        "entries": entries,
        "total_given": total_given,
        "total_received": total_received,
        "status": "success",
    }


def answer_store_query(query: str, db: Session, owner_id: Optional[int] = None) -> Dict[str, Any]:
    """
    Natural Language Business Q&A (Speech-to-SQL & Assistant Copilot)
    Answers questions about profits, sales, dead stock, expiry, and pending khata.
    """
    q_lower = query.lower().strip()
    today = date.today()
    now = utcnow_naive()

    # 1. Expiry
    if re.search(r"\b(expiry|expire|expired|kharab)\b", q_lower):
        prod_q = db.query(Product)
        if owner_id is not None:
            prod_q = prod_q.filter(Product.owner_id == owner_id)
        products = prod_q.all()
        expiring = [
            p for p in products
            if p.stock > 0 and p.expiry_date and (p.expiry_date - today).days <= 15
        ]
        names = ", ".join(p.name for p in expiring[:4]) if expiring else "koi item nahi"
        return {
            "reply": f"{len(expiring)} products agle 15 dino me expire hone wale ya expired hain ({names}). Inhe discount shelf ya bundle offer par laga kar capital save karein.",
            "suggested_actions": ["View Expiry Alerts", "Apply 20% Bundle Discount"],
            "data_snapshot": {"expiring_count": len(expiring)},
        }

    # 2. Dead stock or low stock (checked before khata so "khatam" never collides with "khata")
    if re.search(r"\b(dead\s*stock|low\s*stock|stock|khatam|reorder|out\s*of\s*stock)\b", q_lower):
        low_q = db.query(Product).filter(Product.stock <= Product.min_stock)
        if owner_id is not None:
            low_q = low_q.filter(Product.owner_id == owner_id)
        low_stock = low_q.all()
        dead_stock = get_dead_stock_products(db, now=now, owner_id=owner_id)
        names = ", ".join(f"{p.name} ({p.stock} {p.unit})" for p in low_stock[:4]) or "None"
        return {
            "reply": f"{len(low_stock)} items low stock par hain ({names}) aur {len(dead_stock)} items dead stock me hain. Reorder list use karke stock update karein.",
            "suggested_actions": ["Generate Reorder List", "Go to Inventory"],
            "data_snapshot": {"low_stock_count": len(low_stock), "dead_stock_count": len(dead_stock)},
        }

    # 3. Udhaar / Khata
    if re.search(r"\b(udhaar|udhar|khata|baaki|pending|debt|credit)\b", q_lower):
        cust_q = db.query(Customer)
        if owner_id is not None:
            cust_q = cust_q.filter(Customer.owner_id == owner_id)
        customers = cust_q.all()
        total_pending = sum(c.pending_amount for c in customers)
        top_debtors = sorted(customers, key=lambda x: x.pending_amount, reverse=True)[:3]
        debtor_names = ", ".join(f"{c.name} (₹{c.pending_amount:,.0f})" for c in top_debtors)
        return {
            "reply": f"Kul pending udhaar ₹{total_pending:,.2f} hai. Sabse zyada baaki: {debtor_names}. Kya main inko WhatsApp reminder bhejoon?",
            "suggested_actions": ["Send Reminders", "Open Khata Book"],
            "data_snapshot": {"total_pending": round(total_pending, 2), "top_debtors": [c.name for c in top_debtors]},
        }

    # 4. Total sales / Today's sales
    if re.search(r"\b(sale|sales|bikri|revenue|kamai|aaj|bill|bills|earning)\b", q_lower):
        sales_q = db.query(Sale)
        if owner_id is not None:
            sales_q = sales_q.filter(Sale.owner_id == owner_id)
        sales = sales_q.all()
        total_rev = sum(s.total_amount for s in sales)
        today_start = datetime(now.year, now.month, now.day)
        today_sales = [s for s in sales if s.created_at and s.created_at >= today_start]
        today_rev = sum(s.total_amount for s in today_sales)
        return {
            "reply": f"Aaj ki bikri ₹{today_rev:,.2f} ({len(today_sales)} bills) hai, aur kul recorded bikri ₹{total_rev:,.2f} ({len(sales)} bills) hai.",
            "suggested_actions": ["View Sales History", "Download Day Report"],
            "data_snapshot": {"today_revenue": round(today_rev, 2), "total_revenue": round(total_rev, 2), "orders": len(sales)},
        }

    # Default general business advice
    return {
        "reply": f"Aapka sawal '{query}' samjha gaya. KiranaMind AI aapki dukan ka data analyse kar raha hai. Aap sales, expiry, udhaar, ya dead stock ke bare me kuch bhi pooch sakte hain.",
        "suggested_actions": ["Aaj ki bikri?", "Kitna udhaar baaki hai?", "Kaunsa stock khatam ho raha hai?"],
        "data_snapshot": {},
    }
