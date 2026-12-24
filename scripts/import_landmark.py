#!/usr/bin/env python3
"""
Historic Landmark Cases importer for SCOTUS Archive.

Allows researchers to import foundational U.S. Supreme Court precedent cases
(e.g., Wong Kim Ark, Youngstown, Chevron, Heller, Bruen, Dobbs, West Virginia v. EPA,
Loper Bright) by:
  1. Batch manifest:  python scripts/import_landmark.py --from-file data/landmark_list.json
  2. Single case:     python scripts/import_landmark.py --term 2023 --docket 22-451
  3. By citation:     python scripts/import_landmark.py --citation "343 U.S. 579"

Data sources (100% public & free):
  - Oyez Public API (api.oyez.org) for structured Facts, Question, Conclusion, Votes & Audio
  - Official PDFs from supremecourt.gov (recent terms) or Library of Congress U.S. Reports
    (tile.loc.gov/storage-services/service/ll/usrep/...) for historic bound volumes
  - Optional CourtListener API fallback if COURTLISTENER_API_TOKEN is set

Imported cases are flagged with `is_landmark: true` so daily `sync_scotus.py` runs
always preserve them alongside the rolling 3-term archive.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
CASES_PATH = DATA_DIR / "cases.json"
DEFAULT_MANIFEST = DATA_DIR / "landmark_list.json"
LANDMARK_PDF_DIR = ROOT_DIR / "public" / "pdfs" / "landmarks"

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sync_scotus  # noqa: E402
from summarize_zh import normalize_zh_quotes  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("import_landmark")

USER_AGENT = "Mozilla/5.0 (compatible; SCOTUSArchiveBot/1.0; +https://github.com/scotus-archive)"


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    from bs4 import BeautifulSoup

    txt = BeautifulSoup(raw, "html.parser").get_text(" ", strip=True)
    return re.sub(r"\s+", " ", txt).strip()


def _guess_oyez_historic_slug(citation: str) -> list[str]:
    m = re.match(r"^\s*(\d+)\s+U\.?\s*S\.?\s+(\d+)\s*$", citation or "", re.I)
    if not m:
        return []
    vol = int(m.group(1))
    page = int(m.group(2))
    slug_tail = f"{vol}us{page}"
    # Oyez groups pre-1955 cases into multi-year buckets
    buckets = ["1940-1955", "1900-1940", "1850-1900", "1789-1850"]
    return [f"{b}/{slug_tail}" for b in buckets]


def _guess_loc_pdf_url(citation: str) -> str | None:
    m = re.match(r"^\s*(\d+)\s+U\.?\s*S\.?\s+(\d+)\s*$", citation or "", re.I)
    if not m:
        return None
    vol = int(m.group(1))
    page = int(m.group(2))
    # Library of Congress U.S. Reports digital archive covers vols 1–570+
    if vol < 1 or vol > 575:
        return None
    v_str = f"{vol:03d}"
    p_str = f"{page:03d}"
    return f"https://tile.loc.gov/storage-services/service/ll/usrep/usrep{v_str}/usrep{v_str}{p_str}/usrep{v_str}{p_str}.pdf"


def fetch_oyez_case(session: requests.Session, entry: dict[str, Any]) -> dict[str, Any] | None:
    candidates: list[str] = []
    if entry.get("oyez_slug"):
        candidates.append(f"https://api.oyez.org/cases/{entry['oyez_slug']}")
    if entry.get("term") and entry.get("docket_number"):
        candidates.append(f"https://api.oyez.org/cases/{entry['term']}/{entry['docket_number']}")
    if entry.get("citation"):
        for slug in _guess_oyez_historic_slug(entry["citation"]):
            candidates.append(f"https://api.oyez.org/cases/{slug}")

    for url in dict.fromkeys(candidates):
        try:
            resp = session.get(url, timeout=20)
            if resp.status_code != 200:
                continue
            data = resp.json()
            if isinstance(data, dict) and data.get("name"):
                logger.info("Fetched Oyez metadata from %s (%s)", url, data.get("name"))
                return data
        except Exception as exc:
            logger.debug("Oyez fetch failed for %s: %s", url, exc)
    return None


def find_scotus_slip_pdf(session: requests.Session, term: str, docket: str) -> str | None:
    if not term or not term.isdigit() or int(term) < 2017:
        return None
    yy = term[-2:]
    url = f"https://www.supremecourt.gov/opinions/slipopinion/{yy}"
    try:
        resp = session.get(url, timeout=20)
        if resp.status_code != 200:
            return None
        from bs4 import BeautifulSoup
        from urllib.parse import urljoin

        soup = BeautifulSoup(resp.text, "html.parser")
        for row in soup.find_all("tr"):
            cells = [c.get_text(" ", strip=True) for c in row.find_all("td")]
            if any(c == docket for c in cells):
                a = row.find("a", href=re.compile(r"\.pdf$", re.I))
                if a:
                    return urljoin(url, a["href"])
    except Exception as exc:
        logger.debug("Slip opinion lookup failed for %s/%s: %s", term, docket, exc)
    return None


def download_pdf(session: requests.Session, pdf_url: str, dest: Path, force: bool = False) -> tuple[bool, int]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 10_000 and not force:
        return False, dest.stat().st_size

    logger.info("Downloading Landmark PDF: %s", pdf_url)
    resp = session.get(pdf_url, timeout=60, stream=True)
    resp.raise_for_status()
    tmp = dest.with_suffix(".pdf.tmp")
    size = 0
    with tmp.open("wb") as fh:
        for chunk in resp.iter_content(chunk_size=65536):
            if chunk:
                fh.write(chunk)
                size += len(chunk)
    os.replace(tmp, dest)
    return True, size


def parse_oyez_decision(oyez: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
    decisions = oyez.get("decisions") or []
    if not decisions or not isinstance(decisions[0], dict):
        return None, None
    d0 = decisions[0]
    maj = d0.get("majority_vote")
    min_v = d0.get("minority_vote")
    ratio = f"{maj}-{min_v}" if maj is not None and min_v is not None else None
    votes_out = []
    author_name = None

    for v in d0.get("votes") or []:
        if not isinstance(v, dict):
            continue
        member = v.get("member") or {}
        name = member.get("name") or ""
        last_name = member.get("last_name") or (name.split()[-1] if name else "")
        vote_val = v.get("vote") or "none"
        op_type = v.get("opinion_type") or "none"
        if op_type == "majority" and not author_name:
            author_name = name
        votes_out.append(
            {
                "name": name,
                "last_name": last_name,
                "vote": vote_val,
                "opinion_type": op_type,
                "joining": [],
                "seniority": v.get("seniority", 99),
            }
        )
    votes_out.sort(key=lambda x: x.get("seniority", 99))

    return (
        {
            "majority_vote": maj,
            "minority_vote": min_v,
            "vote_ratio": ratio,
            "winning_party": d0.get("winning_party"),
            "decision_type": d0.get("decision_type"),
            "description": strip_html(d0.get("description") or ""),
            "votes": votes_out,
        },
        author_name,
    )


def extract_timeline_date(oyez: dict[str, Any], event_kw: str) -> str | None:
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    for item in oyez.get("timeline") or []:
        ev = (item.get("event") or "").lower()
        if event_kw in ev:
            dates = item.get("dates") or []
            if dates and isinstance(dates[0], (int, float)):
                return (epoch + timedelta(seconds=float(dates[0]))).strftime("%Y-%m-%d")
    return None


def clean_summary_zh(raw: dict[str, Any] | None) -> dict[str, Any] | None:
    if not raw or not isinstance(raw, dict):
        return None
    seps = []
    for sp in raw.get("separate_opinions_zh") or []:
        if isinstance(sp, dict) and sp.get("summary"):
            seps.append(
                {
                    "justice": normalize_zh_quotes(str(sp.get("justice") or "").strip()),
                    "type": normalize_zh_quotes(str(sp.get("type") or "协同意见").strip()),
                    "summary": normalize_zh_quotes(str(sp.get("summary") or "").strip()),
                }
            )
    return {
        "title_zh": normalize_zh_quotes(str(raw.get("title_zh") or "").strip()),
        "facts_zh": normalize_zh_quotes(str(raw.get("facts_zh") or "").strip()),
        "issue_zh": normalize_zh_quotes(str(raw.get("issue_zh") or "").strip()),
        "majority_points_zh": [
            normalize_zh_quotes(str(x).strip()) for x in (raw.get("majority_points_zh") or []) if str(x).strip()
        ],
        "separate_opinions_zh": seps,
        "significance_zh": normalize_zh_quotes(str(raw.get("significance_zh") or "").strip()),
        "model": "antigravity-landmark-v1",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def import_entries(entries: list[dict[str, Any]], force_pdfs: bool = False) -> int:
    if not CASES_PATH.exists():
        logger.error("%s not found; run scripts/sync_scotus.py first.", CASES_PATH)
        return 0

    data = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    cases_by_id: dict[str, dict[str, Any]] = {c["id"]: c for c in data.get("cases", [])}

    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})
    imported = 0

    for entry in entries:
        oyez = fetch_oyez_case(session, entry)
        if not oyez and not entry.get("name"):
            logger.warning("Skipping entry %s (could not fetch Oyez metadata).", entry)
            continue

        term = str(entry.get("term") or (oyez.get("term") if oyez else "") or "").strip()
        docket = str(entry.get("docket_number") or (oyez.get("docket_number") if oyez else "") or "").strip()
        if not term and oyez:
            dec_date = extract_timeline_date(oyez, "decided")
            if dec_date:
                term = dec_date[:4]
        case_id = entry.get("id") or f"{term}-{docket}"

        # Citation formatting
        cit = entry.get("citation") or ""
        if not cit and oyez and isinstance(oyez.get("citation"), dict):
            c_obj = oyez["citation"]
            if c_obj.get("volume") and c_obj.get("page"):
                cit = f"{c_obj['volume']} U.S. {c_obj['page']}"
            elif c_obj.get("volume"):
                cit = f"{c_obj['volume']} U.S. ___"

        # Resolve PDF URL
        pdf_url = entry.get("pdf_url") or find_scotus_slip_pdf(session, term, docket) or _guess_loc_pdf_url(cit)
        safe_fn = re.sub(r"[^A-Za-z0-9._-]", "_", f"landmark_{case_id}.pdf")
        pdf_dest = LANDMARK_PDF_DIR / safe_fn
        pdf_meta = None
        if pdf_url:
            try:
                _, size_bytes = download_pdf(session, pdf_url, pdf_dest, force=force_pdfs)
                pdf_meta = {
                    "filename": safe_fn,
                    "source_url": pdf_url,
                    "local_path": f"pdfs/landmarks/{safe_fn}",
                    "downloaded": True,
                    "size_bytes": size_bytes,
                }
            except Exception as exc:
                logger.warning("PDF download failed for %s (%s): %s", case_id, pdf_url, exc)

        decision_obj, author_name = parse_oyez_decision(oyez) if oyez else (None, None)
        decided_date = extract_timeline_date(oyez, "decided") if oyez else None
        argued_date = extract_timeline_date(oyez, "argued") if oyez else None
        granted_date = extract_timeline_date(oyez, "granted") if oyez else None

        # Oyez audio links
        oyez_audio = []
        if oyez:
            for a in oyez.get("oral_argument_audio") or []:
                if isinstance(a, dict) and a.get("href"):
                    oyez_audio.append({"title": a.get("title") or "Oral Argument", "url": a["href"]})

        # Official SCOTUS docket URL for modern terms (OT 2017+)
        scotus_docket_url = None
        if term.isdigit() and int(term) >= 2017 and re.match(r"^\d{2}[A-Z]?-\d+$", docket):
            scotus_docket_url = f"https://www.supremecourt.gov/docket/docketfiles/html/public/{docket}.html"

        prev = cases_by_id.get(case_id) or {}
        if pdf_meta and prev.get("pdf", {}).get("sections"):
            pdf_meta["sections"] = prev["pdf"]["sections"]
            pdf_meta["page_count"] = prev["pdf"].get("page_count")

        oyez_web = None
        if oyez and oyez.get("term") and oyez.get("docket_number"):
            slug = entry.get("oyez_slug") or f"{oyez['term']}/{oyez['docket_number']}"
            oyez_web = f"https://www.oyez.org/cases/{slug}"

        case_obj: dict[str, Any] = {
            "id": case_id,
            "term": term,
            "docket_number": docket,
            "name": entry.get("name") or (oyez.get("name") if oyez else case_id),
            "status": "decided",
            "is_landmark": True,
            "landmark_note": entry.get("landmark_note") or prev.get("landmark_note") or "历史里程碑经典先例",
            "citation": cit or prev.get("citation") or "",
            "decided_date": decided_date or prev.get("decided_date"),
            "argued_date": argued_date or prev.get("argued_date"),
            "granted_date": granted_date or prev.get("granted_date"),
            "author": author_name or prev.get("author"),
            "lower_court": (oyez.get("lower_court") or {}).get("name") if oyez and isinstance(oyez.get("lower_court"), dict) else prev.get("lower_court", ""),
            "facts": strip_html(oyez.get("facts_of_the_case") or "") if oyez else prev.get("facts", ""),
            "question": strip_html(oyez.get("question") or "") if oyez else prev.get("question", ""),
            "conclusion": strip_html(oyez.get("conclusion") or "") if oyez else prev.get("conclusion", ""),
            "holding_summary": entry.get("landmark_note") or prev.get("holding_summary", ""),
            "decision": decision_obj or prev.get("decision"),
            "pdf": pdf_meta or prev.get("pdf"),
            "oral_arguments": {"transcript_url": None, "audio_url": None, "oyez_audio": oyez_audio} if oyez_audio else prev.get("oral_arguments"),
            "sources": {
                "oyez_web_url": oyez_web,
                "oyez_api_url": (oyez.get("href") if oyez else None),
                "scotus_docket_url": scotus_docket_url,
                "scotus_opinion_pdf_url": pdf_url,
            },
            "summary_zh": clean_summary_zh(entry.get("summary_zh")) or prev.get("summary_zh"),
            "citations": prev.get("citations"),
            "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        areas = sync_scotus.classify_issue_areas(case_obj)
        case_obj["issue_areas"] = areas
        case_obj["issue_area"] = areas[0] if areas else None

        cases_by_id[case_id] = case_obj
        imported += 1
        logger.info("Imported Landmark Case: %s (%s) — %s", case_id, cit, case_obj["name"])

    # Re-sort: rolling recent cases first by date, landmarks kept in chronological/recent order
    sorted_cases = sorted(
        cases_by_id.values(),
        key=lambda c: (
            0 if c.get("is_landmark") else 1,
            c.get("decided_date") or c.get("argued_date") or c.get("granted_date") or "",
            c.get("term") or "",
            c.get("docket_number") or "",
        ),
        reverse=True,
    )

    recent_cases = [c for c in sorted_cases if not c.get("is_landmark")]
    landmark_cases = [c for c in sorted_cases if c.get("is_landmark")]
    meta = data.get("meta") or {}
    meta.update(
        {
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "terms": sorted({c["term"] for c in recent_cases if c.get("term")}, reverse=True),
            "total_cases": len(sorted_cases),
            "recent_cases_count": len(recent_cases),
            "landmark_count": len(landmark_cases),
            "decided_count": sum(1 for c in sorted_cases if c.get("status") == "decided"),
            "pending_count": sum(1 for c in sorted_cases if c.get("status") == "pending"),
            "dismissed_count": sum(1 for c in sorted_cases if c.get("status") == "dismissed"),
            "pdf_cached_count": sum(1 for c in sorted_cases if (c.get("pdf") or {}).get("downloaded")),
            "zh_summarized_count": sum(1 for c in sorted_cases if c.get("summary_zh")),
        }
    )

    data["meta"] = meta
    data["cases"] = sorted_cases
    tmp = CASES_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, CASES_PATH)
    logger.info("Saved %d total cases (%d rolling + %d landmarks).", len(sorted_cases), len(recent_cases), len(landmark_cases))
    return imported


def main() -> None:
    p = argparse.ArgumentParser(description="Import historic SCOTUS Landmark Cases into SCOTUS Archive.")
    p.add_argument("--from-file", type=Path, help=f"JSON manifest file (default: {DEFAULT_MANIFEST})")
    p.add_argument("--term", help="4-digit Term year (e.g. 2023)")
    p.add_argument("--docket", help="SCOTUS Docket number (e.g. 22-451)")
    p.add_argument("--citation", help="U.S. Reports citation (e.g. '343 U.S. 579')")
    p.add_argument("--pdf-url", help="Optional explicit official PDF URL override")
    p.add_argument("--note", help="Optional short Chinese academic note for this landmark case")
    p.add_argument("--force-pdfs", action="store_true", help="Re-download PDFs even if cached")
    args = p.parse_args()

    entries: list[dict[str, Any]] = []
    if args.term or args.docket or args.citation:
        entries.append(
            {
                "term": args.term or "",
                "docket_number": args.docket or "",
                "citation": args.citation or "",
                "pdf_url": args.pdf_url,
                "landmark_note": args.note,
            }
        )
    else:
        manifest_path = args.from_file or DEFAULT_MANIFEST
        if not manifest_path.exists():
            logger.error("Manifest not found: %s", manifest_path)
            sys.exit(1)
        entries = json.loads(manifest_path.read_text(encoding="utf-8"))

    count = import_entries(entries, force_pdfs=args.force_pdfs)
    if count > 0:
        logger.info("Rebuilding PyMuPDF full-text index, TOC anchors, and precedent citation graph...")
        import index_pdfs

        index_pdfs.main()


if __name__ == "__main__":
    main()
