#!/usr/bin/env python3
"""
PyMuPDF (fitz) PDF indexer & Opinion TOC anchor extractor for SCOTUS Archive.

For every locally cached Slip Opinion PDF in data/cases.json:
1. Detects 1-indexed start page anchors for Syllabus, Opinion of the Court / Per Curiam,
   and every Concurring / Partial Concurring & Dissenting / Dissenting opinion with Justice name.
   Writes `pdf.page_count` and `pdf.sections` into data/cases.json.
2. Builds lightweight Term-sharded full-text page search indexes under `data/pdf_index/`:
   - data/pdf_index/manifest.json
   - data/pdf_index/term_2026.json, term_2025.json, term_2024.json (sub-sharded if > 3.5 MB)
   Loaded lazily by the frontend ONLY when the user uses "判决书全文检索", keeping initial page
   load weight at 0 KB.
"""

from __future__ import annotations

import json
import logging
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pymupdf

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
CASES_PATH = DATA_DIR / "cases.json"
INDEX_DIR = DATA_DIR / "pdf_index"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("index_pdfs")

JUSTICE_ZH: dict[str, str] = {
    "ROBERTS": "罗伯茨",
    "THOMAS": "托马斯",
    "ALITO": "阿利托",
    "SOTOMAYOR": "索托马约尔",
    "KAGAN": "卡根",
    "GORSUCH": "戈萨奇",
    "KAVANAUGH": "卡瓦诺",
    "BARRETT": "巴雷特",
    "JACKSON": "杰克逊",
    "BREYER": "布雷耶",
    "GINSBURG": "金斯伯格",
    "KENNEDY": "肯尼迪",
}
JUSTICE_NAMES_PAT = "|".join(JUSTICE_ZH.keys())


def clean_page_text(raw: str) -> str:
    """Normalize soft hyphens, hyphenated line breaks, ligatures, and whitespace for clean full-text search."""
    if not raw:
        return ""
    s = raw.replace("\ufb00", "ff").replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\ufb03", "ffi").replace("\ufb04", "ffl").replace("\ue405", "fi")
    # Remove soft-hyphen or hard-hyphen line breaks first, then any remaining soft hyphens
    s = re.sub(r"[-\u00ad\u2010]\s*\n\s*", "", s)
    s = s.replace("\u00ad", "")
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def detect_pdf_sections(doc: pymupdf.Document) -> list[dict[str, Any]]:
    """
    Detect 1-indexed start pages of Syllabus, Opinion of the Court / Per Curiam,
    and each Justice's Concurring / Dissenting / Partial opinion.
    """
    sections: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    def add_section(key: str, sec_type: str, label: str, label_zh: str, page: int, justice: str | None = None) -> None:
        if key in seen_keys:
            return
        seen_keys.add(key)
        sections.append(
            {
                "type": sec_type,
                "label": label,
                "label_zh": label_zh,
                "page": page,
                "justice": justice,
            }
        )

    # Heading patterns found in SCOTUS Slip Opinions & Preliminary Prints
    # Real opinion headings end with a period (e.g., "Justice Kagan, ..., concurring in part.")
    # and are never inside parenthetical citations like "(Thomas, J., concurring)".
    body_opinion_start = re.compile(
        rf"(?<!\()\b(?:CHIEF\s+JUSTICE|JUSTICE)\s+({JUSTICE_NAMES_PAT})\b\s*"
        r"(?:,\s*(?:C\.\s*J\.|J\.)?\s*)?"
        r"(?:,\s*with whom [^.\n]{3,220}?\bjoins?\b(?:\s+as to[^.\n]{0,120})?,?)?\s*"
        r"(delivered the opinion of the Court|announced the judgment of the Court|"
        r"concurring in the judgment in part and dissenting in part|"
        r"concurring in part and dissenting in part|"
        r"concurring in the judgment and dissenting in part|"
        r"concurring in part and concurring in the judgment|"
        r"concurring in the judgment|"
        r"concurring in part|"
        r"concurring|"
        r"dissenting in part|"
        r"dissenting)\.",
        re.I,
    )

    running_header_re = re.compile(
        rf"(?<!\()\b({JUSTICE_NAMES_PAT}),\s*(?:C\.\s*J\.|J\.),\s*"
        r"(concurring in(?: the)? judgment in part and dissenting in part|"
        r"concurring in part and dissenting in part|"
        r"concurring in(?: the)? judgment and dissenting in part|"
        r"concurring in(?: the)? judgment|"
        r"concurring in part|"
        r"concurring|"
        r"dissenting in part|"
        r"dissenting)\b(?!\s*\))",
        re.I,
    )

    prev_page_had_syllabus = False
    for page_idx in range(len(doc)):
        page_num = page_idx + 1
        raw_text = doc[page_idx].get_text("text") or ""
        norm = clean_page_text(raw_text)
        top_chunk = norm[:320]
        head_chunk = norm[:1600]

        # 1. Detect Syllabus (page 1 for Slip Opinions, page 2 for Preliminary Prints with cover sheet)
        if page_num <= 3 and "syllabus" not in seen_keys and re.search(r"\bSyllabus\b", norm[:1100]):
            add_section("syllabus", "syllabus", "Syllabus", "判决要旨 (Syllabus)", page_num)
            prev_page_had_syllabus = True
            continue

        # Skip intermediate syllabus pages (running header says "Syllabus" and no new opinion header)
        is_syllabus_page = bool(re.search(r"\bSyllabus\b", top_chunk)) and not re.search(
            r"\bOpinion of the Court\b|\bPER CURIAM\b", top_chunk, re.I
        )
        if is_syllabus_page and prev_page_had_syllabus and not re.search(r"\bSUPREME COURT OF THE UNITED STATES\b", top_chunk):
            continue

        # 2. Detect Opinion of the Court / Per Curiam start
        if "majority" not in seen_keys:
            if re.search(r"\bOpinion of the Court\b", top_chunk, re.I) or (
                re.search(r"\bSUPREME COURT OF THE UNITED STATES\b", head_chunk)
                and re.search(r"\bdelivered the opinion of the Court\b|\bannounced the judgment of the Court\b", head_chunk, re.I)
            ):
                m_auth = re.search(
                    rf"\b(?:CHIEF\s+JUSTICE|JUSTICE)\s+({JUSTICE_NAMES_PAT})\b[^.\n]{{0,120}}\b(?:delivered the opinion|announced the judgment)",
                    head_chunk,
                    re.I,
                )
                j_up = m_auth.group(1).upper() if m_auth else None
                j_cap = j_up.title() if j_up else None
                j_zh = JUSTICE_ZH.get(j_up, "") if j_up else ""
                label = f"Opinion of the Court ({j_cap})" if j_cap else "Opinion of the Court"
                label_zh = f"法庭多数意见 ({j_zh})" if j_zh else "法庭多数意见"
                add_section("majority", "majority", label, label_zh, page_num, j_cap)
                prev_page_had_syllabus = False
            elif re.search(r"\bPER CURIAM\b", head_chunk[:700]):
                add_section("majority", "majority", "Per Curiam Opinion", "法庭全体意见 (Per Curiam)", page_num, "Per Curiam")
                prev_page_had_syllabus = False

        # 3. Detect separate Concurring / Partial / Dissenting opinion starts (body heading first)
        for m in body_opinion_start.finditer(head_chunk):
            j_up = m.group(1).upper()
            role_raw = m.group(2).lower()
            if "delivered the opinion" in role_raw or "announced the judgment" in role_raw:
                if "majority" not in seen_keys:
                    j_cap = j_up.title()
                    j_zh = JUSTICE_ZH.get(j_up, j_cap)
                    add_section("majority", "majority", f"Opinion of the Court ({j_cap})", f"法庭多数意见 ({j_zh})", page_num, j_cap)
                continue

            j_cap = j_up.title()
            j_zh = JUSTICE_ZH.get(j_up, j_cap)
            if "dissent" in role_raw and "concur" in role_raw:
                sec_type, en_role, zh_role = "partial", "Concur/Dissent", "部分协同/异议"
            elif "dissent" in role_raw:
                sec_type, en_role, zh_role = "dissent", "Dissenting", "异议意见"
            else:
                sec_type, en_role, zh_role = "concurrence", "Concurring", "协同意见"

            key = f"sep:{j_up}"
            add_section(key, sec_type, f"{j_cap}, J., {en_role}", f"{zh_role} ({j_zh})", page_num, j_cap)

        # 4. Fallback: running header on subsequent pages if first page heading was formatted unusually
        # Only inspect top 160 chars and skip pages whose running header is still "Opinion of the Court"
        if not re.search(r"\bOpinion of the Court\b", norm[:160], re.I):
            m_rh = running_header_re.search(norm[:160])
            if m_rh:
                j_up = m_rh.group(1).upper()
                role_raw = m_rh.group(2).lower()
                j_cap = j_up.title()
                j_zh = JUSTICE_ZH.get(j_up, j_cap)
                if "dissent" in role_raw and "concur" in role_raw:
                    sec_type, en_role, zh_role = "partial", "Concur/Dissent", "部分协同/异议"
                elif "dissent" in role_raw:
                    sec_type, en_role, zh_role = "dissent", "Dissenting", "异议意见"
                else:
                    sec_type, en_role, zh_role = "concurrence", "Concurring", "协同意见"

                key = f"sep:{j_up}"
                # Running headers usually start on the 2nd page of an opinion; check previous page if unseen
                start_pg = max(1, page_num - 1) if key not in seen_keys else page_num
                add_section(key, sec_type, f"{j_cap}, J., {en_role}", f"{zh_role} ({j_zh})", start_pg, j_cap)

    sections.sort(key=lambda x: (x["page"], 0 if x["type"] == "syllabus" else 1 if x["type"] == "majority" else 2))
    return sections


def atomic_write_json(path: Path, payload: Any, compact: bool = False) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    if compact:
        content = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    else:
        content = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    tmp.write_text(content, encoding="utf-8")
    os.replace(tmp, path)
    return path.stat().st_size


def main() -> None:
    if not CASES_PATH.exists():
        logger.error("%s not found; run scripts/sync_scotus.py first.", CASES_PATH)
        return

    data = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    cases: list[dict[str, Any]] = data.get("cases", [])

    # Clean old index shards before regenerating
    INDEX_DIR.mkdir(parents=True, exist_ok=True)
    for old in INDEX_DIR.glob("*.json"):
        old.unlink()

    by_term_docs: dict[str, list[dict[str, Any]]] = {}
    total_pdfs = 0
    total_pages = 0
    total_sections = 0

    for c in cases:
        pdf_meta = c.get("pdf") or {}
        rel = pdf_meta.get("local_path")
        if not rel or not pdf_meta.get("downloaded"):
            continue
        pdf_path = ROOT_DIR / "public" / rel
        if not pdf_path.exists():
            continue

        try:
            doc = pymupdf.open(str(pdf_path))
        except Exception as exc:
            logger.warning("Failed to open PDF %s: %s", pdf_path.name, exc)
            continue

        page_count = len(doc)
        sections = detect_pdf_sections(doc)
        pdf_meta["page_count"] = page_count
        pdf_meta["sections"] = sections
        total_sections += len(sections)

        pages_payload: list[list[Any]] = []
        for idx in range(page_count):
            cleaned = clean_page_text(doc[idx].get_text("text") or "")
            if cleaned:
                pages_payload.append([idx + 1, cleaned])
        doc.close()

        term = str(c.get("term") or "other")
        by_term_docs.setdefault(term, []).append(
            {
                "id": c["id"],
                "d": c.get("docket_number") or "",
                "n": c.get("name") or "",
                "z": (c.get("summary_zh") or {}).get("title_zh") or "",
                "t": term,
                "p": pages_payload,
            }
        )
        total_pdfs += 1
        total_pages += page_count

    # Write sharded full-text JSON files (keep every shard <= 3.5 MB uncompressed for fast lazy loading)
    MAX_SHARD_BYTES = 3_500_000
    manifest_shards: list[dict[str, Any]] = []
    total_index_bytes = 0

    for term in sorted(by_term_docs.keys(), reverse=True):
        docs = by_term_docs[term]
        sub_shards: list[list[dict[str, Any]]] = []
        current_batch: list[dict[str, Any]] = []
        current_est = 0
        for d in docs:
            est = len(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
            if current_batch and (current_est + est) > MAX_SHARD_BYTES:
                sub_shards.append(current_batch)
                current_batch = []
                current_est = 0
            current_batch.append(d)
            current_est += est
        if current_batch:
            sub_shards.append(current_batch)

        for idx, batch in enumerate(sub_shards, 1):
            filename = f"term_{term}.json" if len(sub_shards) == 1 else f"term_{term}_p{idx}.json"
            shard_path = INDEX_DIR / filename
            sz = atomic_write_json(shard_path, batch, compact=True)
            total_index_bytes += sz
            manifest_shards.append(
                {
                    "term": term,
                    "part": idx,
                    "parts": len(sub_shards),
                    "file": filename,
                    "cases": len(batch),
                    "pages": sum(len(x["p"]) for x in batch),
                    "bytes": sz,
                }
            )
            logger.info("Wrote shard %s: %d cases, %d pages, %.2f MB", filename, len(batch), sum(len(x["p"]) for x in batch), sz / (1024 * 1024))

    manifest = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_pdfs": total_pdfs,
        "total_pages": total_pages,
        "total_bytes": total_index_bytes,
        "shards": manifest_shards,
    }
    atomic_write_json(INDEX_DIR / "manifest.json", manifest, compact=False)

    # Persist updated pdf.sections & pdf.page_count back into data/cases.json
    data.setdefault("meta", {})["pdf_indexed_count"] = total_pdfs
    data["meta"]["pdf_total_pages"] = total_pages
    atomic_write_json(CASES_PATH, data, compact=False)

    logger.info(
        "PDF indexing complete: %d PDFs, %d pages, %d TOC anchors, %.2f MB across %d shards.",
        total_pdfs,
        total_pages,
        total_sections,
        total_index_bytes / (1024 * 1024),
        len(manifest_shards),
    )


if __name__ == "__main__":
    main()
