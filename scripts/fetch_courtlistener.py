#!/usr/bin/env python3
"""
Optional CourtListener REST API v4 extension script for backfilling historical SCOTUS cases.

Supports searching U.S. Supreme Court opinions by keyword and/or docket number and optionally
merging results into data/cases.json.

Environment variable (optional):
- COURTLISTENER_API_TOKEN: Free personal token from https://www.courtlistener.com/profile/tokens/
  If not configured, the script degrades gracefully and exits cleanly without failing pipelines.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT_DIR / "data" / "cases.json"
COURTLISTENER_SEARCH_URL = "https://www.courtlistener.com/api/rest/v4/search/"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("fetch_courtlistener")


def load_dotenv_file(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def map_courtlistener_result(item: dict[str, Any]) -> dict[str, Any]:
    date_filed = (item.get("dateFiled") or "")[:10]
    term_year = date_filed[:4] if len(date_filed) >= 4 else "historical"
    docket = (item.get("docketNumber") or str(item.get("cluster_id") or item.get("id") or "cl")).strip()
    case_name = (item.get("caseName") or item.get("caseNameFull") or docket).strip()
    citations = item.get("citation") or []
    citation_str = citations[0] if isinstance(citations, list) and citations else (str(citations) if citations else "")
    snippet = ""
    opinions = item.get("opinions") or []
    if opinions and isinstance(opinions[0], dict):
        raw_snip = opinions[0].get("snippet") or ""
        snippet = re.sub(r"<[^>]+>", "", raw_snip).strip()

    abs_url = item.get("absolute_url") or ""
    cl_url = f"https://www.courtlistener.com{abs_url}" if abs_url.startswith("/") else abs_url
    case_id = f"{term_year}-{re.sub(r'[^A-Za-z0-9-]+', '', docket)}"
    fp = hashlib.sha256(f"cl:{case_id}:{case_name}:{citation_str}".encode("utf-8")).hexdigest()[:16]

    return {
        "id": case_id,
        "term": term_year,
        "docket_number": docket,
        "additional_docket_numbers": [],
        "name": case_name,
        "status": "decided",
        "case_code": None,
        "case_code_labels": None,
        "lower_court": "",
        "citation": citation_str,
        "release_number": None,
        "author_code": None,
        "author": item.get("judge") or "Supreme Court",
        "granted_date": None,
        "argued_date": None,
        "decided_date": date_filed or None,
        "holding_summary": snippet,
        "description": snippet,
        "facts": "",
        "question": "",
        "conclusion": snippet,
        "decision": None,
        "pdf": None,
        "sources": {
            "scotus_slip_url": None,
            "oyez_url": None,
            "oyez_api_url": None,
            "justia_url": None,
            "courtlistener_url": cl_url or None,
        },
        "summary_zh": None,
        "fingerprint": fp,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def search_courtlistener(
    query: str | None = None,
    docket: str | None = None,
    limit: int = 10,
    token: str | None = None,
) -> list[dict[str, Any]]:
    params: dict[str, Any] = {
        "court": "scotus",
        "type": "o",
        "page_size": min(max(1, limit), 20),
    }
    if query:
        params["q"] = query
    if docket:
        params["docketNumber"] = docket

    headers = {
        "User-Agent": "SCOTUS-Personal-Archive/1.0 (Legal Research)",
        "Accept": "application/json",
    }
    if token:
        headers["Authorization"] = f"Token {token}"

    resp = requests.get(COURTLISTENER_SEARCH_URL, params=params, headers=headers, timeout=25)
    if resp.status_code in (401, 403, 405):
        logger.warning(
            "CourtListener API returned HTTP %d. CourtListener REST API v4 requires a free personal "
            "API token (COURTLISTENER_API_TOKEN) for automated access. Skipping gracefully.",
            resp.status_code,
        )
        return []
    resp.raise_for_status()
    data = resp.json()
    results = data.get("results") or []
    return [map_courtlistener_result(item) for item in results[:limit]]


def merge_into_archive(new_cases: list[dict[str, Any]]) -> int:
    if not new_cases:
        return 0
    if DATA_PATH.exists():
        payload = json.loads(DATA_PATH.read_text(encoding="utf-8"))
        existing = payload.get("cases", [])
    else:
        payload = {"meta": {}, "cases": []}
        existing = []

    by_id = {c["id"]: c for c in existing if c.get("id")}
    added = 0
    for c in new_cases:
        if c["id"] in by_id:
            # Enrich courtlistener_url on existing case without clobbering richer official/Oyez data
            prev = by_id[c["id"]]
            prev.setdefault("sources", {})["courtlistener_url"] = c["sources"].get("courtlistener_url")
        else:
            by_id[c["id"]] = c
            added += 1

    sorted_cases = sorted(
        by_id.values(),
        key=lambda x: (x.get("decided_date") or "", x.get("term") or "", x.get("docket_number") or ""),
        reverse=True,
    )
    payload["cases"] = sorted_cases
    payload.setdefault("meta", {}).update(
        {
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "terms": sorted({c["term"] for c in sorted_cases if c.get("term")}, reverse=True),
            "total_cases": len(sorted_cases),
            "decided_count": sum(1 for c in sorted_cases if c.get("status") == "decided"),
            "pending_count": sum(1 for c in sorted_cases if c.get("status") == "pending"),
        }
    )

    tmp = DATA_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, DATA_PATH)
    return added


def main() -> None:
    parser = argparse.ArgumentParser(description="Optional CourtListener historical SCOTUS case fetcher.")
    parser.add_argument("--query", "-q", help="Keyword query, e.g. 'Chevron deference' or 'Fourth Amendment'")
    parser.add_argument("--docket", "-d", help="Specific docket number, e.g. '22-451'")
    parser.add_argument("--limit", type=int, default=10, help="Maximum results to fetch (1-20).")
    parser.add_argument("--merge", action="store_true", help="Merge fetched cases into data/cases.json.")
    args = parser.parse_args()

    load_dotenv_file(ROOT_DIR / ".env")
    token = (os.environ.get("COURTLISTENER_API_TOKEN") or "").strip()

    if not args.query and not args.docket:
        logger.info("No --query or --docket specified. Example: python scripts/fetch_courtlistener.py -q 'Marbury v. Madison' --merge")
        return

    if not token:
        logger.info(
            "COURTLISTENER_API_TOKEN is not set. CourtListener v4 typically requires a free API token "
            "(https://www.courtlistener.com/profile/tokens/). Attempting request and degrading gracefully if restricted..."
        )

    try:
        cases = search_courtlistener(query=args.query, docket=args.docket, limit=args.limit, token=token or None)
    except Exception as exc:
        logger.warning("CourtListener request failed gracefully: %s", exc)
        return

    logger.info("Fetched %d historical cases from CourtListener.", len(cases))
    for c in cases:
        print(f"- [{c['decided_date'] or 'N/A'}] {c['name']} ({c['citation'] or c['docket_number']})")

    if args.merge and cases:
        added = merge_into_archive(cases)
        logger.info("Merged into %s (%d new cases added).", DATA_PATH, added)


if __name__ == "__main__":
    main()
