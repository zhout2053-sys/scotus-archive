#!/usr/bin/env python3
"""
Incremental sync engine for Personal U.S. Supreme Court Case Archive.

Sources (all public & free):
1. supremecourt.gov:
   - Slip Opinions (current + recent 2 terms) & official PDF caching
   - Granted & Noted Lists (PDF caching + structured docket parsing)
   - Orders of the Court (Order Lists & Miscellaneous Orders + PDF caching + highlight extraction)
2. api.oyez.org:
   - Case facts, legal questions, conclusions, timeline dates, lower court,
     and Justice vote ratios & ideological/coalition distributions.

Outputs:
- data/cases.json
- data/updates.json
- data/sync_state.json
- public/pdfs/{opinions,orders,granted_noted}/*.pdf
"""

from __future__ import annotations

import argparse
import hashlib
import html as html_lib
import json
import logging
import os
import random
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup
from pypdf import PdfReader
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
PUBLIC_PDF_DIR = ROOT_DIR / "public" / "pdfs"
OPINIONS_PDF_DIR = PUBLIC_PDF_DIR / "opinions"
ORDERS_PDF_DIR = PUBLIC_PDF_DIR / "orders"
GRANTED_PDF_DIR = PUBLIC_PDF_DIR / "granted_noted"

SCOTUS_BASE = "https://www.supremecourt.gov"
OYEZ_API_BASE = "https://api.oyez.org"

# Verified directly against https://www.supremecourt.gov/opinions/definitions.aspx
JUSTICE_CODE_MAP: dict[str, str] = {
    "R": "John G. Roberts, Jr.",
    "T": "Clarence Thomas",
    "A": "Samuel A. Alito, Jr.",
    "SS": "Sonia Sotomayor",
    "EK": "Elena Kagan",
    "NG": "Neil M. Gorsuch",
    "BK": "Brett M. Kavanaugh",
    "AB": "Amy Coney Barrett",
    "KJ": "Ketanji Brown Jackson",
    "PC": "Per Curiam",
    "D": "Decree",
    "B": "Stephen G. Breyer",
    "G": "Ruth Bader Ginsburg",
    "AK": "Anthony M. Kennedy",
}

CASE_CODE_JURISDICTION = {
    "C": "Certiorari",
    "A": "Appeal",
    "Q": "Certified Question",
}
CASE_CODE_COURT = {
    "S": "State Court",
    "F": "U.S. Court of Appeals",
    "T": "Three-Judge District Court",
    "M": "Court of Appeals for the Armed Forces",
    "O": "Other Court",
}
CASE_CODE_NATURE = {
    "X": "Civil",
    "Y": "Criminal",
    "H": "Habeas Corpus",
}

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("sync_scotus")


class PoliteHttpClient:
    """HTTP session with retries, timeouts, polite User-Agent, and per-host rate limiting."""

    def __init__(self, delay: float = 0.55, timeout: int = 25):
        self.delay = max(0.1, delay)
        self.timeout = timeout
        self._last_request_by_host: dict[str, float] = {}

        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "SCOTUS-Personal-Archive/1.0 (+https://www.supremecourt.gov)"
                ),
                "Accept-Language": "en-US,en;q=0.9",
            }
        )
        retry = Retry(
            total=4,
            connect=3,
            read=3,
            status=4,
            backoff_factor=1.2,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=("GET", "HEAD"),
            raise_on_status=False,
        )
        adapter = HTTPAdapter(max_retries=retry)
        self.session.mount("https://", adapter)
        self.session.mount("http://", adapter)

    def _throttle(self, url: str) -> None:
        host = urlparse(url).netloc
        now = time.monotonic()
        last = self._last_request_by_host.get(host, 0.0)
        wait = self.delay - (now - last)
        if wait > 0:
            time.sleep(wait + random.uniform(0.05, 0.25))
        self._last_request_by_host[host] = time.monotonic()

    def get_text(self, url: str) -> str:
        self._throttle(url)
        resp = self.session.get(url, timeout=self.timeout)
        resp.raise_for_status()
        return resp.text

    def get_json(self, url: str) -> Any | None:
        self._throttle(url)
        resp = self.session.get(
            url,
            headers={"Accept": "application/json"},
            timeout=self.timeout,
        )
        if resp.status_code == 404:
            return None
        resp.raise_for_status()
        return resp.json()

    def download_file(self, url: str, dest: Path, force: bool = False) -> tuple[bool, int]:
        """Download binary file atomically if missing or forced. Returns (downloaded_now, size_bytes)."""
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not force and dest.exists() and dest.stat().st_size > 1024:
            return False, dest.stat().st_size

        self._throttle(url)
        tmp_path = dest.with_suffix(dest.suffix + ".tmp")
        try:
            with self.session.get(url, stream=True, timeout=max(self.timeout, 45)) as resp:
                resp.raise_for_status()
                total = 0
                with open(tmp_path, "wb") as f:
                    for chunk in resp.iter_content(chunk_size=65536):
                        if chunk:
                            f.write(chunk)
                            total += len(chunk)
            if total < 256:
                raise ValueError(f"Downloaded file unexpectedly small ({total} bytes): {url}")
            os.replace(tmp_path, dest)
            return True, total
        except Exception:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            raise


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_us_short_date(text: str | None) -> str | None:
    """Convert M/D/YY or MM/DD/YY or M/D/YYYY into YYYY-MM-DD."""
    if not text:
        return None
    s = text.strip()
    for fmt in ("%m/%d/%y", "%m/%d/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def unix_ts_to_iso(ts: int | float | None) -> str | None:
    if ts is None:
        return None
    try:
        return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")
    except (ValueError, TypeError, OSError):
        return None


def clean_html_to_text(raw_html: str | None) -> str:
    """Convert Oyez HTML snippets into clean readable paragraphs."""
    if not raw_html:
        return ""
    soup = BeautifulSoup(raw_html, "html.parser")
    paragraphs = []
    for p in soup.find_all(["p", "li"]):
        txt = re.sub(r"\s+", " ", p.get_text(" ", strip=True)).strip()
        if txt:
            paragraphs.append(txt)
    if paragraphs:
        return "\n\n".join(paragraphs)
    return re.sub(r"\s+", " ", soup.get_text(" ", strip=True)).strip()


def sanitize_filename(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("_")


def decode_case_code(code: str | None) -> dict[str, str] | None:
    if not code or len(code) != 3:
        return None
    c = code.upper()
    if c[0] not in CASE_CODE_JURISDICTION:
        return None
    return {
        "jurisdiction": CASE_CODE_JURISDICTION.get(c[0], c[0]),
        "court_type": CASE_CODE_COURT.get(c[1], c[1]),
        "nature": CASE_CODE_NATURE.get(c[2], c[2]),
    }


def make_case_id(term: str, docket: str) -> str:
    return f"{term}-{re.sub(r'[^A-Za-z0-9-]+', '', docket)}"


# Ordered by seniority for syllabus vote fallback parsing
SITTING_JUSTICES: list[tuple[str, str, int]] = [
    ("Roberts", "John G. Roberts, Jr.", 1),
    ("Thomas", "Clarence Thomas", 2),
    ("Alito", "Samuel A. Alito, Jr.", 3),
    ("Sotomayor", "Sonia Sotomayor", 4),
    ("Kagan", "Elena Kagan", 5),
    ("Gorsuch", "Neil Gorsuch", 6),
    ("Kavanaugh", "Brett M. Kavanaugh", 7),
    ("Barrett", "Amy Coney Barrett", 8),
    ("Jackson", "Ketanji Brown Jackson", 9),
]
JUSTICE_BY_LAST = {last.lower(): (last, full, sen) for last, full, sen in SITTING_JUSTICES}


def normalize_case_title(raw: str) -> str:
    """Convert ALL-CAPS Granted/Noted case names into cleaner legal title case."""
    cleaned = re.sub(r"\s+", " ", raw).strip()
    if cleaned.isupper() and len(cleaned) > 6:
        words = cleaned.split(" ")
        minor = {"V.", "OF", "THE", "FOR", "IN", "ON", "AND", "TO", "AT", "BY"}
        acronyms = {
            "U.S.", "USA", "U.S.A.", "LLC", "D.C.", "D.", "C.", "DOGE", "FCC",
            "FTC", "SEC", "EPA", "FBI", "CIA", "DHS", "WBI", "GA", "NY", "CA",
            "FL", "TX", "OH", "KY", "ND", "AK", "RNC", "DNC", "NCAA", "NFL",
        }
        title_abbrevs = {"INC.": "Inc.", "CORP.": "Corp.", "CO.": "Co.", "BD.": "Bd.", "DIST.": "Dist.", "ATT’Y": "Att’y", "ATT'Y": "Att'y", "UNIV.": "Univ.", "COMM.": "Comm.", "DEPT.": "Dept.", "GEN.": "Gen."}
        out = []
        for idx, w in enumerate(words):
            core = w.strip("(),;")
            if w == "V.":
                out.append("v.")
            elif core in title_abbrevs:
                out.append(w.replace(core, title_abbrevs[core]))
            elif core in acronyms:
                out.append(w)
            elif idx > 0 and core in minor:
                out.append(w.lower())
            elif re.match(r"^[A-Z]\.$", core):
                out.append(w)
            else:
                parts = re.split(r"([-’'/(),;])", w)
                out.append(
                    "".join(
                        p
                        if (p in "-’'/(),;" or p in acronyms)
                        else (title_abbrevs[p] if p in title_abbrevs else p.capitalize())
                        for p in parts
                    )
                )
        return " ".join(out)
    return cleaned


def extract_decision_from_opinion_pdf(pdf_path: Path) -> dict[str, Any] | None:
    """
    Fallback parser that extracts Justice vote coalitions from the official Slip Opinion
    PDF Syllabus (e.g. 'Roberts, C. J., delivered the opinion of the Court, in which ... joined.')
    when Oyez's structured decisions array is not yet populated.
    """
    try:
        reader = PdfReader(str(pdf_path))
        text = "\n".join((pg.extract_text() or "") for pg in reader.pages[: min(8, len(reader.pages))])
    except Exception:
        return None

    # Normalize PDF hyphenation & common fi ligature drop ('fled' -> 'filed')
    text = re.sub(r"-\s*\n\s*", "", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\bfled\b", "filed", text)

    start_re = re.compile(
        r"((?:Roberts|Thomas|Alito|Sotomayor|Kagan|Gorsuch|Kavanaugh|Barrett|Jackson),\s*"
        r"(?:C\.\s*J\.|J\.),\s*(?:delivered the opinion of the Court|announced the judgment of the Court))",
        re.I,
    )
    m_start = start_re.search(text)
    if not m_start:
        return None

    tail = text[m_start.start() : m_start.start() + 2600]
    # Hard cut before slip opinion horizontal rules, page headers, or editorial notes
    hard_cut = re.search(
        r"(?:_{3,}|\bNOTE:\s+Where it is feasible\b|\bSUPREME COURT OF THE UNITED STATES\b|\bCite as:\s*\d+\s*U\.\s*S\.)",
        tail,
    )
    raw_block = tail[: hard_cut.start()].strip() if hard_cut else tail.strip()

    # Protect abbreviations before splitting sentences
    abbr_pairs = [
        ("C. J.", "C_J_"),
        ("JJ.", "JJ_"),
        ("J.", "J_"),
        ("p.", "p_"),
        ("Pp.", "Pp_"),
        ("No.", "No_"),
        ("Nos.", "Nos_"),
        ("U. S.", "U_S_"),
        ("et al.", "et_al_"),
        ("Jr.", "Jr_"),
        ("Sr.", "Sr_"),
        ("St.", "St_"),
    ]
    protected = raw_block
    for abbr, token in abbr_pairs:
        protected = protected.replace(abbr, token)
    raw_sentences = [s.strip() for s in re.split(r"\.\s+", protected) if s.strip()]

    def restore_abbr(s: str) -> str:
        out = s
        for abbr, token in abbr_pairs:
            out = out.replace(token, abbr)
        return out.strip()

    def find_justices(segment: str) -> list[str]:
        found = []
        for last, _, _ in SITTING_JUSTICES:
            if re.search(rf"\b{last}\b", segment, re.I):
                found.append(last)
        return found

    counsel_re = re.compile(
        r"\b(?:argued the cause|on the briefs|for petitioner|for respondent|for appellant|for appellee|"
        r"for the united states|amicus curiae|solicitor general|attorney general|counsel of record|"
        r"deputy solicitor|assistant to the solicitor)\b",
        re.I,
    )
    alignment_verb_re = re.compile(
        r"\b(?:delivered|announced|joined|filed|concur|dissent|took no part|opinion|judgment)\b",
        re.I,
    )

    # Keep only the contiguous prefix of sentences belonging to the Justice alignment block
    sentences: list[str] = []
    for idx, rs in enumerate(raw_sentences):
        restored = restore_abbr(rs).rstrip(". ")
        if not restored:
            continue
        if idx == 0:
            sentences.append(restored)
            continue
        if counsel_re.search(restored):
            break
        if find_justices(restored) and alignment_verb_re.search(restored):
            sentences.append(restored)
        else:
            break

    clean_block = ". ".join(sentences).strip()
    if clean_block and not clean_block.endswith("."):
        clean_block += "."

    votes_map: dict[str, dict[str, Any]] = {}

    def set_vote(last: str, side: str, opinion_type: str, joining: list[str] | None = None, overwrite_side: bool = False) -> None:
        _, full, sen = JUSTICE_BY_LAST[last.lower()]
        cur = votes_map.get(last)
        if not cur:
            votes_map[last] = {
                "name": full,
                "last_name": last,
                "vote": side,
                "opinion_type": opinion_type,
                "joining": list(joining or []),
                "seniority": sen,
                "ideology": None,
            }
        else:
            if overwrite_side and cur["opinion_type"] != "majority":
                cur["vote"] = side
            if opinion_type != "none" and cur["opinion_type"] == "none":
                cur["opinion_type"] = opinion_type
            for j in joining or []:
                if j not in cur["joining"] and j != last:
                    cur["joining"].append(j)

    main_author = None
    for idx, sent in enumerate(sentences):
        lower = sent.lower()

        if idx == 0:
            # Main opinion sentence
            author_m = re.match(
                r"^(Roberts|Thomas|Alito|Sotomayor|Kagan|Gorsuch|Kavanaugh|Barrett|Jackson)\b",
                sent,
                re.I,
            )
            if not author_m:
                return None
            author = JUSTICE_BY_LAST[author_m.group(1).lower()][0]
            main_author = author
            set_vote(author, "majority", "majority")
            if "unanimous" in lower:
                for last, _, _ in SITTING_JUSTICES:
                    if last != author:
                        set_vote(last, "majority", "none", [author])
            elif "in which" in lower:
                join_part = sent[lower.index("in which") :]
                for j_last in find_justices(join_part):
                    if j_last != author:
                        set_vote(j_last, "majority", "none", [author])
            continue

        # Handle continuation sentence like "Roberts, C. J., and Thomas ... joined that opinion in full..."
        if "filed" not in lower:
            if "joined" in lower and "dissent" not in lower and main_author:
                for j_last in find_justices(sent):
                    if j_last != main_author:
                        set_vote(j_last, "majority", "none", [main_author])
            continue

        before_filed, after_filed = re.split(r"\bfiled\b", sent, maxsplit=1, flags=re.I)
        authors = find_justices(before_filed)
        if not authors:
            continue
        primary_author = authors[0]

        joiners = []
        if "in which" in after_filed.lower():
            join_seg = after_filed[after_filed.lower().index("in which") :]
            joiners = [j for j in find_justices(join_seg) if j not in authors]

        af_low = after_filed.lower()
        if "dissenting" in af_low and "concurring" in af_low:
            is_maj_judgment = "concurring in the judgment and" in af_low or "concurring in part" in af_low
            side = "majority" if is_maj_judgment else "minority"
            for a in authors:
                set_vote(a, side, "concurrence/dissent", overwrite_side=(side == "minority"))
            for j in joiners:
                set_vote(j, side, "none", [primary_author], overwrite_side=(side == "minority"))
        elif "dissenting" in af_low:
            for a in authors:
                set_vote(a, "minority", "dissent", overwrite_side=True)
            for j in joiners:
                set_vote(j, "minority", "none", [primary_author], overwrite_side=True)
        elif "concurring" in af_low:
            for a in authors:
                set_vote(a, "majority", "concurrence")
            for j in joiners:
                set_vote(j, "majority", "none", [primary_author])

    if len(votes_map) < 5:
        return None

    votes_list = sorted(votes_map.values(), key=lambda x: x["seniority"])
    maj_n = sum(1 for v in votes_list if v["vote"] == "majority")
    min_n = sum(1 for v in votes_list if v["vote"] == "minority")
    block_low = clean_block.lower()
    has_partial = any(
        v["opinion_type"] == "concurrence/dissent" for v in votes_list
    ) or ("dissenting in part" in block_low)
    return {
        "decision_type": "majority opinion" if maj_n > min_n else "opinion of the Court",
        "majority_vote": maj_n,
        "minority_vote": min_n,
        "vote_ratio": f"{maj_n}-{min_n}",
        "winning_party": "",
        "votes": votes_list,
        "source": "scotus_pdf_syllabus",
        "has_partial_opinion": has_partial,
        "alignment_note": clean_block,
    }


ISSUE_AREA_RULES: list[tuple[str, str]] = [
    (
        "第一修正案 · 言论与宗教自由",
        r"\b(?:first amendment|free speech|free exercise|establishment clause|religious|church|catholic|baptist|ministerial|defamation|obscenity|censorship|tiktok|age verification|parental opt-out)\b|第一修正案|言论自由|宗教自由",
    ),
    (
        "刑事程序与宪法权利 (第4/5/6/8修正案)",
        r"\b(?:fourth amendment|fifth amendment|sixth amendment|eighth amendment|habeas|aedpa|sentencing|miranda|double jeopardy|confrontation clause|cruel and unusual|death penalty|capital punishment|execution|geofence|warrant|indictment|criminal|felon|robbery|murder|prisoner|2255|2254|acca|armed career criminal|bivens|excessive force|use of force)\b|第四修正案|第五修正案|第六修正案|第八修正案|人身保护令|刑事程序|死刑",
    ),
    (
        "第十四修正案 · 平等保护与公民权",
        r"\b(?:fourteenth amendment|equal protection|citizenship clause|birthright citizenship|due process|title ix|title vii|civil rights|discrimination|transgender|sex-based|racial|ada|americans with disabilities|rehabilitation act|medicaid|section 1983|§\s*1983)\b|第十四修正案|平等保护|出生公民权|反歧视|民权",
    ),
    (
        "权力分立与行政法",
        r"\b(?:separation of powers|appointments clause|removal power|nondelegation|major questions|administrative procedure act|apa\b|executive power|presidential|universal injunction|agency|fcc\b|fda\b|nrc\b|ftc\b|sec\b|doge\b|federal reserve|tariff|ieepa|arbitrary and capricious)\b|权力分立|行政法|总统免职权|禁止授权|全国性禁令",
    ),
    (
        "选举法、枪支与宪法第二修正案",
        r"\b(?:second amendment|firearm|gun|rifle|pistol|ghost gun|handgun|election|voting|ballot|redistricting|gerrymandering|campaign finance|feca\b|congressional map|absentee ballot)\b|第二修正案|枪支|选举法|选区重划|竞选资金",
    ),
    (
        "移民法与国家安全",
        r"\b(?:immigration|ina\b|asylum|deportation|removal order|alien|border|homeland security|dhs\b|iirira|visa|noncitizen|unlawfully present)\b|移民法|庇护|驱逐出境|边境",
    ),
    (
        "环境法、土地与自然资源",
        r"\b(?:clean water act|clean air act|nepa\b|epa\b|environmental|emissions|climate|takings clause|eminent domain|property rights|water rights|forfeiture|land use|public lands)\b|环境法|清洁水法|清洁空气法|征收条款|土地",
    ),
    (
        "联邦民事程序、管辖权与仲裁",
        r"\b(?:jurisdiction|standing|arbitration|faa\b|rule 60|rule 12|rule 23|class action|remand|venue|sovereign immunity|fsia\b|forum|statute of limitations|attorney.?s fees|prevailing party|res judicata|preemption|mootness|diversity)\b|民事程序|管辖权|仲裁|主权豁免|诉讼时效|集体诉讼",
    ),
    (
        "商事、税务、知识产权与劳工",
        r"\b(?:trademark|lanham act|copyright|patent|antitrust|securities|bankruptcy|tax\b|irs\b|erisa\b|flsa\b|labor|employment|rico\b|false claims act|fca\b|patent|epic games|pepsico|copyright|wire fraud|mail fraud|tort|products liability|medicare|hospital)\b|知识产权|商标|版权|反垄断|证券|破产|税法|劳工|欺诈",
    ),
]


def classify_issue_areas(case_obj: dict[str, Any]) -> list[str]:
    """Deterministically assign 1-2 scholarly Supreme Court legal issue categories."""
    zh = case_obj.get("summary_zh") or {}
    corpus = " ".join(
        str(x or "")
        for x in (
            case_obj.get("name"),
            case_obj.get("holding_summary"),
            case_obj.get("question"),
            case_obj.get("description"),
            (case_obj.get("facts") or "")[:900],
            (case_obj.get("conclusion") or "")[:900],
            zh.get("issue_zh"),
            zh.get("facts_zh"),
        )
    )
    scores: list[tuple[int, int, str]] = []
    for idx, (label, pattern) in enumerate(ISSUE_AREA_RULES):
        matches = re.findall(pattern, corpus, re.I)
        if matches:
            scores.append((len(matches), -idx, label))
    if not scores:
        nature = ((case_obj.get("case_code_labels") or {}).get("nature") or "").lower()
        if "criminal" in nature or "habeas" in nature:
            return ["刑事程序与宪法权利 (第4/5/6/8修正案)"]
        return ["其他联邦制定法与程序争议"]
    scores.sort(reverse=True)
    return [label for _, _, label in scores[:2]]


def discover_recent_terms(client: PoliteHttpClient, count: int = 3) -> list[str]:
    """
    Dynamically discover the current + recent (count - 1) Term two-digit codes
    from supremecourt.gov/opinions/slipopinion.
    """
    current_yr = datetime.now(timezone.utc).year
    guess_two = str(current_yr % 100).zfill(2)
    url = f"{SCOTUS_BASE}/opinions/slipopinion/{guess_two}"
    try:
        html = client.get_text(url)
    except Exception:
        prev_two = str((current_yr - 1) % 100).zfill(2)
        html = client.get_text(f"{SCOTUS_BASE}/opinions/slipopinion/{prev_two}")

    soup = BeautifulSoup(html, "html.parser")
    btn_div = soup.find(id=re.compile(r"upButtons$", re.I))
    terms: list[str] = []
    if btn_div:
        for a in btn_div.find_all("a", href=True):
            href = a["href"].strip()
            if re.fullmatch(r"\d{2}", href):
                terms.append(href)
    if not terms:
        # Fallback based on October Term calendar
        now = datetime.now(timezone.utc)
        latest = now.year if now.month >= 10 else now.year - 1
        terms = [str((latest - i) % 100).zfill(2) for i in range(count)]
    return terms[:count]


def fetch_slip_opinions(client: PoliteHttpClient, term_yy: str) -> list[dict[str, Any]]:
    """Parse real Slip Opinions tables (#cellTop10 + #cellMore) for a given 2-digit term."""
    url = f"{SCOTUS_BASE}/opinions/slipopinion/{term_yy}"
    term_full = f"20{term_yy}"
    logger.info("Fetching Slip Opinions for OT %s (%s)", term_full, url)
    html = client.get_text(url)
    soup = BeautifulSoup(html, "html.parser")

    list_div = soup.find("div", id="list")
    if not list_div:
        logger.warning("Could not find #list container on %s", url)
        return []

    records: list[dict[str, Any]] = []
    seen_dockets: set[str] = set()

    for table in list_div.find_all("table", class_=re.compile(r"table-bordered")):
        for tr in table.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) < 6:
                continue
            r_num = tds[0].get_text(strip=True)
            date_raw = tds[1].get_text(strip=True)
            docket = tds[2].get_text(strip=True)
            name_cell = tds[3]
            justice_code = tds[4].get_text(strip=True)
            citation = re.sub(r"\s+", " ", tds[5].get_text(" ", strip=True)).strip()

            link = name_cell.find("a", href=True)
            if not link or not docket:
                continue

            name = re.sub(r"\s+", " ", link.get_text(" ", strip=True)).strip()
            holding_summary = html_lib.unescape(link.get("title", "") or "").strip()
            pdf_href = link["href"].strip()
            pdf_url = urljoin(SCOTUS_BASE, pdf_href)
            decided_iso = parse_us_short_date(date_raw)

            # Guard against supremecourt.gov embedding prior-term rows inside #list on young terms
            m_pdf_yy = re.search(r"/opinions/(\d{2})pdf/", pdf_href, re.I)
            if m_pdf_yy and m_pdf_yy.group(1) != term_yy:
                continue
            if decided_iso and term_full.isdigit():
                t_yr = int(term_full)
                if decided_iso < f"{t_yr}-10-01" or decided_iso > f"{t_yr + 1}-09-30":
                    continue

            # Deduplicate in case a docket appears more than once (keep latest R-)
            dedupe_key = f"{term_full}:{docket}:{r_num}"
            if dedupe_key in seen_dockets:
                continue
            seen_dockets.add(dedupe_key)

            records.append(
                {
                    "term": term_full,
                    "term_yy": term_yy,
                    "release_number": r_num,
                    "decided_date": decided_iso,
                    "decided_date_raw": date_raw,
                    "docket_number": docket,
                    "name": name,
                    "holding_summary": holding_summary,
                    "author_code": justice_code,
                    "author": JUSTICE_CODE_MAP.get(justice_code, justice_code or "Unknown"),
                    "citation": citation,
                    "pdf_source_url": pdf_url,
                    "scotus_slip_url": url,
                }
            )

    logger.info("Parsed %d slip opinions for OT %s", len(records), term_full)
    return records


def fetch_orders(client: PoliteHttpClient, term_yy: str, max_items: int = 30) -> list[dict[str, Any]]:
    """Parse real Orders of the Court list for a given 2-digit term."""
    url = f"{SCOTUS_BASE}/orders/ordersofthecourt/{term_yy}"
    term_full = f"20{term_yy}"
    logger.info("Fetching Orders of the Court for OT %s (%s)", term_full, url)
    try:
        html = client.get_text(url)
    except Exception as exc:
        logger.warning("Failed to fetch orders for OT %s: %s", term_full, exc)
        return []

    soup = BeautifulSoup(html, "html.parser")
    accordion = soup.find("div", id="accordion")
    if not accordion:
        return []

    orders: list[dict[str, Any]] = []
    for block in accordion.select(".column2 > div"):
        spans = block.find_all("span")
        link = block.find("a", href=True)
        if not link or not spans:
            continue
        date_raw = spans[0].get_text(strip=True)
        date_iso = parse_us_short_date(date_raw)
        label = re.sub(r"\s+", " ", link.get_text(" ", strip=True)).strip()
        href = link["href"].strip()
        pdf_url = urljoin(SCOTUS_BASE, href)
        pdf_stem = Path(urlparse(pdf_url).path).stem

        label_lower = label.lower()
        if "order list" in label_lower or "zor" in pdf_stem.lower():
            order_type = "order_list"
        elif "rules" in label_lower:
            order_type = "rules_order"
        else:
            order_type = "misc_order"

        orders.append(
            {
                "id": f"order-{term_full}-{sanitize_filename(pdf_stem)}",
                "type": order_type,
                "term": term_full,
                "date": date_iso or "",
                "date_raw": date_raw,
                "label": label,
                "pdf_source_url": pdf_url,
                "pdf_filename": f"{term_full}_{sanitize_filename(Path(urlparse(pdf_url).path).name)}",
            }
        )
        if len(orders) >= max_items:
            break

    logger.info("Parsed %d orders for OT %s", len(orders), term_full)
    return orders


def extract_order_pdf_highlights(pdf_path: Path, order_type: str) -> tuple[str, list[str]]:
    """Extract concise summary & cert-grant / key highlights from a cached Order PDF."""
    try:
        reader = PdfReader(str(pdf_path))
        pages_text = []
        for page in reader.pages[: min(4, len(reader.pages))]:
            pages_text.append(page.extract_text() or "")
        text = "\n".join(pages_text)
    except Exception as exc:
        logger.debug("Could not extract text from %s: %s", pdf_path.name, exc)
        return "", []

    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
    lines = [ln for ln in lines if ln]

    sections = []
    known_headings = (
        "CERTIORARI GRANTED",
        "CERTIORARI -- SUMMARY DISPOSITIONS",
        "ORDERS IN PENDING CASES",
        "CERTIORARI DENIED",
        "APPEALS -- SUMMARY DISPOSITIONS",
        "REHEARINGS DENIED",
    )
    for h in known_headings:
        if any(h in ln.upper() for ln in lines):
            sections.append(h.title().replace("--", "—"))

    highlights: list[str] = []
    # Capture docket entries appearing near the top (granted / summary dispositions / misc orders)
    docket_pat = re.compile(r"^(\d{2}[A-Z]?\d*-\d+|\d{2}A\d+|No\.\s*\d{2}[A-Z]?-\d+)\s*[\)\]\.,;:]?\s+(.+)$")
    for ln in lines[:90]:
        m = docket_pat.match(ln)
        if m:
            rest = re.sub(r"^[\)\]\s]+", "", m.group(2)).strip()
            rest = re.sub(r"\s*\)\s+", " ", rest)
            if not rest or len(rest) < 3:
                continue
            entry = f"{m.group(1)} {rest}"
            if len(entry) > 110:
                entry = entry[:107].rsplit(" ", 1)[0].rstrip(" ,;:") + "..."
            if entry not in highlights:
                highlights.append(entry)
        if len(highlights) >= 5:
            break

    def clean_truncate_snippet(raw_text: str, max_len: int = 280) -> str:
        # Remove stray consolidation right-parentheses like "26-96 ) " or "26-201 )"
        cleaned = re.sub(r"(\b\d{2}[A-Z]?\d*-\d+)\s*\)+", r"\1", raw_text)
        cleaned = re.sub(r"(?<!\()\s*\)\s+", " ", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        if not cleaned:
            return ""
        if len(cleaned) <= max_len:
            # If text still appears truncated mid-phrase (no terminal punctuation), add ellipsis
            if cleaned[-1] not in ".!?)":
                cleaned = cleaned.rstrip(" ,;:-") + "..."
            return cleaned
        # Prefer ending cleanly at a full sentence boundary before max_len
        window = cleaned[:max_len]
        last_sent = max(window.rfind(". "), window.rfind("? "), window.rfind("! "))
        if last_sent >= int(max_len * 0.45):
            return window[: last_sent + 1].strip()
        # Otherwise truncate cleanly at a word boundary and append ellipsis
        cut = window.rsplit(" ", 1)[0].rstrip(" ,;:-(")
        return (cut or window[: max_len - 3]).strip() + "..."

    if order_type == "order_list":
        if sections:
            summary = f"Official Order List ({len(reader.pages)} pages) covering: {', '.join(sections[:4])}."
        else:
            summary = f"Official Order List ({len(reader.pages)} pages) including certiorari & pending docket actions."
    else:
        # For a Miscellaneous Order, gather up to 16 meaningful body lines so sentences stay intact
        body_lines = [
            ln
            for ln in lines
            if not ln.startswith("(ORDER LIST")
            and not re.match(r"^(MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY),", ln.upper())
            and not ln.startswith("SUPREME COURT")
            and not re.fullmatch(r"-\s*\d+\s*-", ln)
            and not re.fullmatch(r"\d+", ln)
        ]
        raw_snippet = " ".join(body_lines[:16])
        snippet = clean_truncate_snippet(raw_snippet, max_len=280)
        summary = snippet or f"Miscellaneous Order ({len(reader.pages)} pages)."

    return summary, highlights


def fetch_scotus_qp_text(client: PoliteHttpClient, docket: str) -> dict[str, str] | None:
    """
    Fetch official Question Presented PDF from supremecourt.gov/qp/{yy}-{num:05d}qp.pdf
    for newly granted pending cases not yet populated in Oyez.
    """
    m = re.fullmatch(r"(\d{2})-(\d+)", docket.strip())
    if not m:
        return None
    yy, num = m.group(1), int(m.group(2))
    url = f"{SCOTUS_BASE}/qp/{yy}-{num:05d}qp.pdf"
    try:
        client._throttle(url)
        resp = client.session.get(url, timeout=client.timeout)
        if resp.status_code != 200 or len(resp.content) < 512:
            return None
        import io
        reader = PdfReader(io.BytesIO(resp.content))
        raw = "\n".join((pg.extract_text() or "") for pg in reader.pages)
    except Exception as exc:
        logger.debug("QP PDF unavailable for %s: %s", docket, exc)
        return None

    text = re.sub(r"-\s*\n\s*", "", raw)
    qp_match = re.search(r"QUESTION(?:S)?\s+PRESENTED:\s*([\s\S]+?)(?:LOWER COURT CASE NUMBER:|$)", text, re.I)
    question = ""
    if qp_match:
        q_raw = qp_match.group(1).strip()
        q_clean = re.sub(r"[ \t]+", " ", re.sub(r"\n(?![0-9]+\.)", " ", q_raw))
        question = re.sub(r"\s+", " ", q_clean).strip()

    below_match = re.search(r"DECISION BELOW:\s*(.+)", text, re.I)
    consol_match = re.search(r"CONSOLIDATED WITH\s+([^\n]+)", text, re.I)
    meta_notes = []
    if below_match:
        meta_notes.append(f"Decision below: {below_match.group(1).strip()}.")
    if consol_match:
        meta_notes.append(f"Consolidated with {consol_match.group(1).strip()}.")
    return {
        "question": question,
        "description": " ".join(meta_notes).strip(),
        "qp_url": url,
    }


def fetch_oral_argument_links(client: PoliteHttpClient, term_full: str) -> dict[str, dict[str, str]]:
    """
    Scrape official SCOTUS Oral Argument Transcript PDF and Audio page links
    for a given 4-digit term (e.g. '2026').
    """
    result: dict[str, dict[str, str]] = {}
    # 1. Transcripts index
    t_url = f"{SCOTUS_BASE}/oral_arguments/argument_transcript/{term_full}"
    try:
        html = client.get_text(t_url)
        soup = BeautifulSoup(html, "html.parser")
        for a in soup.find_all("a", href=True):
            href = a["href"].strip()
            if "argument_transcripts/" in href and href.lower().endswith(".pdf"):
                docket = a.get_text(strip=True)
                if re.match(r"^\d{2}[A-Z]?-\d+$", docket):
                    full_href = urljoin(t_url, href)
                    result.setdefault(docket, {})["transcript_url"] = full_href
    except Exception as exc:
        logger.debug("Transcript index unavailable for OT %s: %s", term_full, exc)

    # 2. Audio index
    a_url = f"{SCOTUS_BASE}/oral_arguments/argument_audio/{term_full}"
    try:
        html = client.get_text(a_url)
        soup = BeautifulSoup(html, "html.parser")
        for a in soup.find_all("a", href=True):
            href = a["href"].strip()
            if "/audio/" in href:
                docket = a.get_text(strip=True)
                if re.match(r"^\d{2}[A-Z]?-\d+$", docket):
                    full_href = urljoin(a_url, href)
                    result.setdefault(docket, {})["audio_url"] = full_href
    except Exception as exc:
        logger.debug("Audio index unavailable for OT %s: %s", term_full, exc)

    logger.info("Indexed %d oral argument links for OT %s", len(result), term_full)
    return result


def fetch_granted_noted_list(client: PoliteHttpClient, term_yy: str, force_pdf: bool = False) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """
    Download official Granted & Noted List PDF for the term and parse case entries.
    Verified against live https://www.supremecourt.gov/orders/26grantednotedlist.pdf.
    """
    term_full = f"20{term_yy}"
    pdf_url = f"{SCOTUS_BASE}/orders/{term_yy}grantednotedlist.pdf"
    dest = GRANTED_PDF_DIR / f"{term_yy}grantednotedlist.pdf"
    try:
        # Granted & Noted list updates frequently during the active term, so refresh for current term
        downloaded, size_bytes = client.download_file(pdf_url, dest, force=force_pdf)
        logger.info(
            "Granted & Noted PDF OT %s: %s (%d bytes)",
            term_full,
            "downloaded" if downloaded else "cached",
            size_bytes,
        )
    except Exception as exc:
        logger.warning("Granted & Noted PDF unavailable for OT %s (%s): %s", term_full, pdf_url, exc)
        return [], None

    try:
        reader = PdfReader(str(dest))
        full_text = "\n".join((p.extract_text() or "") for p in reader.pages)
    except Exception as exc:
        logger.warning("Failed to parse Granted & Noted PDF %s: %s", dest.name, exc)
        return [], None

    as_of_match = re.search(r"As of\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})", full_text)
    as_of = as_of_match.group(1) if as_of_match else None

    # Stop parsing before summary statistics or CASE CODE KEY
    cutoff = re.search(rf"\b{term_full}\s+TERM\s+CASES\s+FOR\s+ARGUMENT\b|CASE CODE KEY", full_text)
    body_text = full_text[: cutoff.start()] if cutoff else full_text

    docket_line_re = re.compile(
        r"^\s*(\d{2}-\d+|Orig\.\s*\d+)(?:\)\d+)?\s+([A-Z]{3})\s+(.+?)\s*$"
    )
    meta_court_re = re.compile(r"Court:\s*(.+?)\s+Granted:\s*(\d{1,2}/\d{1,2}/\d{2,4})", re.I)
    meta_arg_re = re.compile(r"Argument Date:\s*(\d{1,2}/\d{1,2}/\d{2,4})", re.I)
    meta_result_re = re.compile(r"Result:\s*(.+)$", re.I)

    entries: list[dict[str, Any]] = []
    current_group: list[dict[str, Any]] = []
    in_note_section = False

    def flush_group() -> None:
        nonlocal current_group
        if current_group:
            entries.extend(current_group)
            current_group = []

    for raw_line in body_text.splitlines():
        line = re.sub(r"\s+", " ", raw_line).strip()
        if not line:
            continue
        if (
            line.startswith("SUPREME COURT OF")
            or line.startswith("GRANTED & NOTED")
            or line.startswith("OCTOBER TERM")
            or line.startswith("As of ")
            or re.fullmatch(r"-\s*\d+\s*-", line)
        ):
            continue
        if line.upper() == "NOTE:":
            flush_group()
            in_note_section = True
            continue

        m_doc = docket_line_re.match(line)
        if m_doc:
            # Consolidated cases put 2 docket lines right next to each other before Court:/Granted:
            if current_group and current_group[0].get("granted_date") is not None:
                flush_group()
            docket = m_doc.group(1).strip()
            code = m_doc.group(2).strip()
            name = m_doc.group(3).strip()
            current_group.append(
                {
                    "term": term_full,
                    "docket_number": docket,
                    "case_code": code,
                    "case_code_labels": decode_case_code(code),
                    "name": normalize_case_title(name),
                    "lower_court": "",
                    "granted_date": None,
                    "argued_date": None,
                    "status": "dismissed" if in_note_section else "pending",
                    "result_note": None,
                }
            )
            continue

        if not current_group:
            continue

        m_court = meta_court_re.search(line)
        if m_court:
            lower = m_court.group(1).strip()
            granted = parse_us_short_date(m_court.group(2))
            for item in current_group:
                item["lower_court"] = lower
                item["granted_date"] = granted
            continue

        m_arg = meta_arg_re.search(line)
        if m_arg:
            arg_date = parse_us_short_date(m_arg.group(1))
            for item in current_group:
                item["argued_date"] = arg_date
            continue

        m_res = meta_result_re.search(line)
        if m_res:
            res_text = m_res.group(1).strip()
            for item in current_group:
                item["result_note"] = res_text
                if "DISMISSED" in res_text.upper():
                    item["status"] = "dismissed"
            continue

        if line.startswith("Order:"):
            continue

        # Continuation of a multi-line case title (only before Court:/Granted: appears)
        if current_group[-1]["granted_date"] is None:
            current_group[-1]["name"] = normalize_case_title(
                f"{current_group[-1]['name']} {line}"
            )

    flush_group()
    logger.info("Parsed %d granted/noted cases for OT %s (as of %s)", len(entries), term_full, as_of)
    pdf_meta = {
        "term": term_full,
        "as_of": as_of,
        "source_url": pdf_url,
        "local_path": f"pdfs/granted_noted/{dest.name}",
        "size_bytes": size_bytes,
    }
    return entries, pdf_meta


def fetch_oyez_term_index(client: PoliteHttpClient, term_full: str) -> dict[str, dict[str, Any]]:
    """Fetch all Oyez case summaries for a term and index by normalized docket number."""
    url = f"{OYEZ_API_BASE}/cases?filter=term:{term_full}&page=0&per_page=150"
    logger.info("Fetching Oyez case index for OT %s", term_full)
    try:
        data = client.get_json(url)
    except Exception as exc:
        logger.warning("Oyez index request failed for OT %s: %s", term_full, exc)
        return {}

    if not isinstance(data, list):
        return {}

    index: dict[str, dict[str, Any]] = {}
    for item in data:
        docket = (item.get("docket_number") or "").strip()
        if docket:
            index[docket] = item
    logger.info("Indexed %d Oyez cases for OT %s", len(index), term_full)
    return index


def parse_oyez_detail(detail: dict[str, Any]) -> dict[str, Any]:
    """Extract Facts, Question, Conclusion, Timeline, and Justice vote breakdown from Oyez detail JSON."""
    timeline_map: dict[str, str] = {}
    for ev in detail.get("timeline") or []:
        ev_name = (ev.get("event") or "").strip().lower()
        dates = ev.get("dates") or []
        if ev_name and dates:
            iso = unix_ts_to_iso(dates[0])
            if iso:
                timeline_map[ev_name] = iso

    decision_obj = None
    decisions = detail.get("decisions") or []
    if decisions:
        d = decisions[0]
        maj = d.get("majority_vote")
        min_v = d.get("minority_vote")
        votes_out = []
        for v in d.get("votes") or []:
            member = v.get("member") or {}
            joining_raw = v.get("joining") or []
            joining_names = [
                j.get("last_name") or j.get("name")
                for j in joining_raw
                if isinstance(j, dict) and (j.get("last_name") or j.get("name"))
            ]
            votes_out.append(
                {
                    "name": member.get("name") or "",
                    "last_name": member.get("last_name") or "",
                    "vote": v.get("vote") or "",
                    "opinion_type": v.get("opinion_type") or "none",
                    "joining": joining_names,
                    "seniority": v.get("seniority"),
                    "ideology": v.get("ideology"),
                }
            )
        # Sort by seniority ascending for consistent coalition display
        votes_out.sort(key=lambda x: (x["seniority"] is None, x["seniority"] or 99))
        decision_obj = {
            "decision_type": d.get("decision_type") or "",
            "majority_vote": maj,
            "minority_vote": min_v,
            "vote_ratio": f"{maj}-{min_v}" if maj is not None and min_v is not None else None,
            "winning_party": d.get("winning_party") or "",
            "votes": votes_out,
        }

    lower_court = None
    if isinstance(detail.get("lower_court"), dict):
        lower_court = detail["lower_court"].get("name")

    citation_str = None
    cit = detail.get("citation")
    if isinstance(cit, dict) and cit.get("volume"):
        page = cit.get("page") or "___"
        citation_str = f"{cit['volume']} U.S. {page}"

    oyez_audio_entries = []
    for oa in detail.get("oral_argument_audio") or []:
        if isinstance(oa, dict) and not oa.get("unavailable"):
            oyez_audio_entries.append(
                {
                    "title": oa.get("title") or "Oral Argument",
                    "oyez_url": f"https://www.oyez.org/cases/{detail.get('term')}/{detail.get('docket_number')}",
                    "media_id": oa.get("id"),
                }
            )

    return {
        "name": detail.get("name"),
        "additional_docket_numbers": detail.get("additional_docket_numbers") or [],
        "lower_court": lower_court,
        "granted_date": timeline_map.get("granted"),
        "argued_date": timeline_map.get("argued"),
        "decided_date": timeline_map.get("decided"),
        "description": (detail.get("description") or "").strip(),
        "facts": clean_html_to_text(detail.get("facts_of_the_case")),
        "question": clean_html_to_text(detail.get("question")),
        "conclusion": clean_html_to_text(detail.get("conclusion")),
        "decision": decision_obj,
        "citation": citation_str,
        "oral_argument_audio": oyez_audio_entries,
        "oyez_api_url": detail.get("href"),
        "oyez_url": f"https://www.oyez.org/cases/{detail.get('term')}/{detail.get('docket_number')}",
        "justia_url": detail.get("justia_url"),
    }


def compute_fingerprint(case_obj: dict[str, Any]) -> str:
    """Stable hash of upstream case content (excluding updated_at and summary_zh)."""
    payload = {
        "status": case_obj.get("status"),
        "name": case_obj.get("name"),
        "citation": case_obj.get("citation"),
        "decided_date": case_obj.get("decided_date"),
        "argued_date": case_obj.get("argued_date"),
        "holding_summary": case_obj.get("holding_summary"),
        "pdf_source_url": (case_obj.get("pdf") or {}).get("source_url"),
        "facts_len": len(case_obj.get("facts") or ""),
        "conclusion_len": len(case_obj.get("conclusion") or ""),
        "vote_ratio": (case_obj.get("decision") or {}).get("vote_ratio"),
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:16]


def load_existing_cases() -> dict[str, dict[str, Any]]:
    path = DATA_DIR / "cases.json"
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        items = data.get("cases", []) if isinstance(data, dict) else data
        return {c["id"]: c for c in items if isinstance(c, dict) and c.get("id")}
    except Exception as exc:
        logger.warning("Could not read existing %s: %s", path, exc)
        return {}


def load_existing_updates() -> dict[str, dict[str, Any]]:
    path = DATA_DIR / "updates.json"
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        items = data.get("updates", []) if isinstance(data, dict) else data
        return {u["id"]: u for u in items if isinstance(u, dict) and u.get("id")}
    except Exception as exc:
        logger.warning("Could not read existing %s: %s", path, exc)
        return {}


def atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def sync(args: argparse.Namespace) -> bool:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    OPINIONS_PDF_DIR.mkdir(parents=True, exist_ok=True)
    ORDERS_PDF_DIR.mkdir(parents=True, exist_ok=True)
    GRANTED_PDF_DIR.mkdir(parents=True, exist_ok=True)

    client = PoliteHttpClient(delay=args.delay, timeout=args.timeout)

    if args.terms:
        terms_yy = [str(t)[-2:].zfill(2) for t in args.terms]
    else:
        terms_yy = discover_recent_terms(client, count=3)

    terms_full = [f"20{t}" for t in terms_yy]
    logger.info("Target Terms: %s", ", ".join(f"OT {t}" for t in terms_full))

    existing_cases = load_existing_cases()
    existing_updates = load_existing_updates()
    merged_cases: dict[str, dict[str, Any]] = dict(existing_cases)

    stats = {
        "opinions_synced": 0,
        "granted_synced": 0,
        "orders_synced": 0,
        "pdfs_downloaded": 0,
        "oyez_enriched": 0,
        "cases_changed": 0,
    }

    # 1. Fetch Oyez term indexes & SCOTUS oral argument links (fast lookup tables)
    oyez_indexes: dict[str, dict[str, dict[str, Any]]] = {}
    oral_arg_indexes: dict[str, dict[str, dict[str, str]]] = {}
    for term_full in terms_full:
        oyez_indexes[term_full] = fetch_oyez_term_index(client, term_full)
        oral_arg_indexes[term_full] = fetch_oral_argument_links(client, term_full)

    # 2. Fetch Slip Opinions across target terms
    all_slip_opinions: list[dict[str, Any]] = []
    for t_yy in terms_yy:
        try:
            term_ops = fetch_slip_opinions(client, t_yy)
            if args.max_cases_per_term and args.max_cases_per_term > 0:
                term_ops = term_ops[: args.max_cases_per_term]
            all_slip_opinions.extend(term_ops)
        except Exception as exc:
            logger.error("Error fetching slip opinions for %s: %s", t_yy, exc)

    # Sort newest first
    all_slip_opinions.sort(
        key=lambda x: (x.get("decided_date") or "", int(x["release_number"]) if str(x.get("release_number", "")).isdigit() else 0),
        reverse=True,
    )

    if args.max_cases and args.max_cases > 0:
        logger.info("Limiting slip opinions to most recent %d (--max-cases)", args.max_cases)
        all_slip_opinions = all_slip_opinions[: args.max_cases]

    # 3. Process Slip Opinions (PDF caching + Oyez detail enrichment + PDF syllabus vote fallback)
    updates_map: dict[str, dict[str, Any]] = dict(existing_updates)
    granted_pdfs_meta: list[dict[str, Any]] = []

    def is_paginated_pdf(url_or_name: str) -> bool:
        return bool(re.search(r"\d+us\d+r\d+", url_or_name, re.I))

    def should_check_oyez(prev_case: dict[str, Any] | None) -> bool:
        if prev_case is None or args.refresh_oyez:
            return True
        if prev_case.get("status") != "decided":
            return True
        if not prev_case.get("facts") or not prev_case.get("decision"):
            checked_at = prev_case.get("oyez_checked_at")
            if checked_at:
                try:
                    dt = datetime.strptime(checked_at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
                    if (datetime.now(timezone.utc) - dt).total_seconds() < 12 * 3600:
                        return False
                except ValueError:
                    pass
            return True
        return False

    for op in all_slip_opinions:
        term = op["term"]
        docket = op["docket_number"]
        case_id = make_case_id(term, docket)
        prev = merged_cases.get(case_id)
        prev_pdf = (prev or {}).get("pdf") or {}

        pdf_url = op["pdf_source_url"]
        pdf_orig_name = Path(urlparse(pdf_url).path).name
        pdf_filename = f"{term}_{sanitize_filename(pdf_orig_name)}"
        pdf_dest = OPINIONS_PDF_DIR / pdf_filename
        pdf_rel = f"pdfs/opinions/{pdf_filename}"

        # Guard against Akamai edge cache occasionally returning an older non-paginated slip link
        # when we already cached the newer paginated preliminary-print PDF locally.
        if (
            not args.force_pdfs
            and prev_pdf.get("downloaded")
            and prev_pdf.get("local_path")
            and prev_pdf.get("source_url") != pdf_url
            and is_paginated_pdf(prev_pdf.get("filename") or "")
            and not is_paginated_pdf(pdf_filename)
        ):
            cached_existing = ROOT_DIR / "public" / prev_pdf["local_path"]
            if cached_existing.exists() and cached_existing.stat().st_size > 1024:
                pdf_url = prev_pdf["source_url"]
                pdf_filename = prev_pdf["filename"]
                pdf_dest = cached_existing
                pdf_rel = prev_pdf["local_path"]

        pdf_size = 0
        pdf_ok = False
        try:
            force_pdf = args.force_pdfs or (
                prev_pdf.get("source_url") not in (None, pdf_url)
            )
            dl_now, pdf_size = client.download_file(pdf_url, pdf_dest, force=force_pdf)
            pdf_ok = True
            if dl_now:
                stats["pdfs_downloaded"] += 1
                logger.info("Downloaded opinion PDF: %s (%d KB)", pdf_filename, pdf_size // 1024)
        except Exception as exc:
            logger.warning("Failed to download PDF %s: %s", pdf_url, exc)
            if pdf_dest.exists():
                pdf_ok = True
                pdf_size = pdf_dest.stat().st_size

        # Decide whether to fetch Oyez detail (incremental with 12h cooldown for missing votes)
        oyez_summary = oyez_indexes.get(term, {}).get(docket)
        oyez_data: dict[str, Any] = {}
        oyez_checked_now = None
        if oyez_summary and oyez_summary.get("href") and should_check_oyez(prev):
            oyez_checked_now = utc_now_iso()
            try:
                det = client.get_json(oyez_summary["href"])
                if isinstance(det, dict):
                    oyez_data = parse_oyez_detail(det)
                    if oyez_data.get("decision"):
                        oyez_data["decision"]["source"] = "oyez"
                    stats["oyez_enriched"] += 1
                    logger.info("Enriched from Oyez: %s (%s)", op["name"], docket)
            except Exception as exc:
                logger.warning("Oyez detail failed for %s (%s): %s", docket, term, exc)

        # Build merged record preserving existing fields & summary_zh
        base = dict(prev) if prev else {}
        decision_val = oyez_data.get("decision") or base.get("decision")
        if not decision_val and pdf_ok and pdf_dest.exists():
            parsed_dec = extract_decision_from_opinion_pdf(pdf_dest)
            if parsed_dec:
                decision_val = parsed_dec
                logger.info(
                    "Extracted vote alignment from PDF syllabus: %s (%s)",
                    op["name"],
                    parsed_dec.get("vote_ratio"),
                )

        case_obj: dict[str, Any] = {
            "id": case_id,
            "term": term,
            "docket_number": docket,
            "additional_docket_numbers": oyez_data.get("additional_docket_numbers")
            or base.get("additional_docket_numbers")
            or [],
            "name": op["name"] or oyez_data.get("name") or base.get("name") or docket,
            "status": "decided",
            "case_code": base.get("case_code"),
            "case_code_labels": base.get("case_code_labels"),
            "lower_court": oyez_data.get("lower_court") or base.get("lower_court") or "",
            "citation": op["citation"] or oyez_data.get("citation") or base.get("citation") or "",
            "release_number": op["release_number"],
            "author_code": op["author_code"],
            "author": op["author"],
            "granted_date": oyez_data.get("granted_date") or base.get("granted_date"),
            "argued_date": oyez_data.get("argued_date") or base.get("argued_date"),
            "decided_date": op["decided_date"] or oyez_data.get("decided_date") or base.get("decided_date"),
            "holding_summary": op["holding_summary"] or base.get("holding_summary") or "",
            "description": oyez_data.get("description") or base.get("description") or "",
            "facts": oyez_data.get("facts") or base.get("facts") or "",
            "question": oyez_data.get("question") or base.get("question") or "",
            "conclusion": oyez_data.get("conclusion") or base.get("conclusion") or "",
            "decision": decision_val,
            "pdf": {
                "source_url": pdf_url,
                "local_path": pdf_rel if pdf_ok else None,
                "filename": pdf_filename,
                "size_bytes": pdf_size,
                "downloaded": pdf_ok,
                "sections": prev_pdf.get("sections") or [],
            },
            "oral_arguments": (
                {
                    "transcript_url": (oral_arg_indexes.get(term, {}).get(docket) or {}).get("transcript_url")
                    or (base.get("oral_arguments") or {}).get("transcript_url"),
                    "audio_url": (oral_arg_indexes.get(term, {}).get(docket) or {}).get("audio_url")
                    or (base.get("oral_arguments") or {}).get("audio_url"),
                    "oyez_audio": oyez_data.get("oral_argument_audio")
                    or (base.get("oral_arguments") or {}).get("oyez_audio")
                    or [],
                }
                if (
                    oral_arg_indexes.get(term, {}).get(docket)
                    or oyez_data.get("oral_argument_audio")
                    or base.get("oral_arguments")
                )
                else None
            ),
            "sources": {
                "scotus_slip_url": op["scotus_slip_url"],
                "oyez_url": oyez_data.get("oyez_url") or (base.get("sources") or {}).get("oyez_url"),
                "oyez_api_url": oyez_data.get("oyez_api_url") or (base.get("sources") or {}).get("oyez_api_url"),
                "justia_url": oyez_data.get("justia_url") or (base.get("sources") or {}).get("justia_url"),
                "courtlistener_url": (base.get("sources") or {}).get("courtlistener_url"),
            },
            "summary_zh": base.get("summary_zh"),
            "citations": base.get("citations"),
            "is_landmark": base.get("is_landmark", False),
            "landmark_note": base.get("landmark_note"),
            "oyez_checked_at": oyez_checked_now or base.get("oyez_checked_at"),
            "updated_at": base.get("updated_at") or utc_now_iso(),
        }

        fp = compute_fingerprint(case_obj)
        if not prev or prev.get("fingerprint") != fp:
            case_obj["fingerprint"] = fp
            case_obj["updated_at"] = utc_now_iso()
            stats["cases_changed"] += 1
        else:
            case_obj["fingerprint"] = fp

        merged_cases[case_id] = case_obj
        stats["opinions_synced"] += 1

        # Add/update timeline entry for this Slip Opinion
        upd_id = f"opinion-{case_id}"
        vote_tag = f" · {(case_obj['decision'] or {}).get('vote_ratio')}" if (case_obj.get("decision") or {}).get("vote_ratio") else ""
        updates_map[upd_id] = {
            "id": upd_id,
            "type": "opinion",
            "date": case_obj["decided_date"] or "",
            "term": term,
            "title": case_obj["name"],
            "subtitle": f"Slip Opinion · No. {docket} · {case_obj['author']}{vote_tag} · {case_obj['citation']}".strip(" ·"),
            "summary": case_obj["holding_summary"] or case_obj["description"] or "",
            "highlights": [],
            "docket_number": docket,
            "case_id": case_id,
            "pdf_local_path": pdf_rel if pdf_ok else None,
            "pdf_source_url": pdf_url,
        }

    # 4. Fetch Granted & Noted List for current term (and recent terms' PDF cache)
    current_term_yy = terms_yy[0]
    for idx, t_yy in enumerate(terms_yy):
        # Always force-refresh current term's Granted & Noted PDF; cache older ones incrementally
        entries, g_meta = fetch_granted_noted_list(client, t_yy, force_pdf=(idx == 0))
        if g_meta:
            granted_pdfs_meta.append(g_meta)

        limit_granted = args.max_granted if args.max_granted is not None else (8 if (args.max_cases or args.max_cases_per_term) else 100)
        added_pending = 0
        for g in entries:
            term = g["term"]
            docket = g["docket_number"]
            case_id = make_case_id(term, docket)
            prev = merged_cases.get(case_id)

            # If already decided via Slip Opinion, just enrich with case_code / granted_date / argued_date
            if prev and prev.get("status") == "decided":
                changed_meta = False
                if not prev.get("case_code") and g.get("case_code"):
                    prev["case_code"] = g["case_code"]
                    prev["case_code_labels"] = g["case_code_labels"]
                    changed_meta = True
                if not prev.get("granted_date") and g.get("granted_date"):
                    prev["granted_date"] = g["granted_date"]
                    changed_meta = True
                if not prev.get("argued_date") and g.get("argued_date"):
                    prev["argued_date"] = g["argued_date"]
                    changed_meta = True
                if changed_meta:
                    prev["fingerprint"] = compute_fingerprint(prev)
                    prev["updated_at"] = utc_now_iso()
                    stats["cases_changed"] += 1
                continue

            # Only add new pending/dismissed entries from the current active term (idx == 0);
            # older terms' unmatched entries are consolidated companion dockets already disposed of.
            if idx > 0:
                continue

            if added_pending >= limit_granted:
                continue

            oyez_summary = oyez_indexes.get(term, {}).get(docket)
            oyez_data = {}
            need_oyez = bool(
                oyez_summary
                and (prev is None or args.refresh_oyez or not prev.get("question"))
            )
            if need_oyez and oyez_summary and oyez_summary.get("href"):
                try:
                    det = client.get_json(oyez_summary["href"])
                    if isinstance(det, dict):
                        oyez_data = parse_oyez_detail(det)
                        stats["oyez_enriched"] += 1
                except Exception as exc:
                    logger.warning("Oyez detail failed for pending %s (%s): %s", docket, term, exc)

            base = dict(prev) if prev else {}
            qp_data = {}
            if not (oyez_data.get("question") or base.get("question")):
                qp_res = fetch_scotus_qp_text(client, docket)
                if qp_res:
                    qp_data = qp_res
                    logger.info("Enriched Question Presented from SCOTUS QP PDF: %s", docket)

            scotus_oa = oral_arg_indexes.get(term, {}).get(docket) or {}
            oyez_oa = oyez_data.get("oral_argument_audio") or (base.get("oral_arguments") or {}).get("oyez_audio") or []
            oral_args_obj = (
                {
                    "transcript_url": scotus_oa.get("transcript_url")
                    or (base.get("oral_arguments") or {}).get("transcript_url"),
                    "audio_url": scotus_oa.get("audio_url")
                    or (base.get("oral_arguments") or {}).get("audio_url"),
                    "oyez_audio": oyez_oa,
                }
                if (scotus_oa or oyez_oa or base.get("oral_arguments"))
                else None
            )

            case_obj = {
                "id": case_id,
                "term": term,
                "docket_number": docket,
                "additional_docket_numbers": oyez_data.get("additional_docket_numbers")
                or base.get("additional_docket_numbers")
                or [],
                "name": oyez_data.get("name") or base.get("name") or g["name"] or docket,
                "status": g["status"],
                "case_code": g.get("case_code") or base.get("case_code"),
                "case_code_labels": g.get("case_code_labels") or base.get("case_code_labels"),
                "lower_court": oyez_data.get("lower_court") or base.get("lower_court") or g.get("lower_court") or "",
                "citation": base.get("citation") or "",
                "release_number": None,
                "author_code": None,
                "author": None,
                "granted_date": g.get("granted_date") or oyez_data.get("granted_date") or base.get("granted_date"),
                "argued_date": g.get("argued_date") or oyez_data.get("argued_date") or base.get("argued_date"),
                "decided_date": None,
                "holding_summary": g.get("result_note") or base.get("holding_summary") or "",
                "description": oyez_data.get("description") or qp_data.get("description") or base.get("description") or "",
                "facts": oyez_data.get("facts") or base.get("facts") or "",
                "question": oyez_data.get("question") or qp_data.get("question") or base.get("question") or "",
                "conclusion": oyez_data.get("conclusion") or base.get("conclusion") or "",
                "decision": base.get("decision"),
                "pdf": base.get("pdf"),
                "oral_arguments": oral_args_obj,
                "sources": {
                    "scotus_slip_url": qp_data.get("qp_url") or f"{SCOTUS_BASE}/orders/grantednotedlists.aspx",
                    "oyez_url": oyez_data.get("oyez_url") or (base.get("sources") or {}).get("oyez_url"),
                    "oyez_api_url": oyez_data.get("oyez_api_url") or (base.get("sources") or {}).get("oyez_api_url"),
                    "justia_url": oyez_data.get("justia_url") or (base.get("sources") or {}).get("justia_url"),
                    "courtlistener_url": (base.get("sources") or {}).get("courtlistener_url"),
                },
                "summary_zh": base.get("summary_zh"),
                "updated_at": base.get("updated_at") or utc_now_iso(),
            }

            fp = compute_fingerprint(case_obj)
            if not prev or prev.get("fingerprint") != fp:
                case_obj["fingerprint"] = fp
                case_obj["updated_at"] = utc_now_iso()
                stats["cases_changed"] += 1
            else:
                case_obj["fingerprint"] = fp

            merged_cases[case_id] = case_obj
            added_pending += 1
            stats["granted_synced"] += 1

            # Record recent cert grants into timeline for current term
            if term == f"20{current_term_yy}" and case_obj.get("granted_date"):
                upd_id = f"grant-{case_id}"
                arg_info = f" · Oral Argument {case_obj['argued_date']}" if case_obj.get("argued_date") else ""
                updates_map[upd_id] = {
                    "id": upd_id,
                    "type": "cert_granted",
                    "date": case_obj["granted_date"],
                    "term": term,
                    "title": case_obj["name"],
                    "subtitle": f"Certiorari Granted · No. {docket} · {case_obj['lower_court']}{arg_info}".strip(" ·"),
                    "summary": case_obj["question"][:280] if case_obj.get("question") else (case_obj["description"] or ""),
                    "highlights": [],
                    "docket_number": docket,
                    "case_id": case_id,
                    "pdf_local_path": g_meta["local_path"] if g_meta else None,
                    "pdf_source_url": g_meta["source_url"] if g_meta else None,
                }

    # 5. Fetch Orders of the Court (current + previous term) & cache recent Order PDFs
    order_limit = args.max_orders
    raw_orders: list[dict[str, Any]] = []
    for t_yy in terms_yy[:2]:
        raw_orders.extend(fetch_orders(client, t_yy, max_items=order_limit))

    raw_orders.sort(key=lambda x: x.get("date") or "", reverse=True)
    raw_orders = raw_orders[:order_limit]

    for idx, ord_item in enumerate(raw_orders):
        upd_id = ord_item["id"]
        prev_upd = updates_map.get(upd_id)
        pdf_dest = ORDERS_PDF_DIR / ord_item["pdf_filename"]
        pdf_rel = f"pdfs/orders/{ord_item['pdf_filename']}"

        pdf_ok = pdf_dest.exists() and pdf_dest.stat().st_size > 1024
        if not args.no_order_pdfs and idx < args.max_order_pdfs:
            try:
                dl_now, _ = client.download_file(ord_item["pdf_source_url"], pdf_dest, force=args.force_pdfs)
                pdf_ok = True
                if dl_now:
                    stats["pdfs_downloaded"] += 1
                    logger.info("Downloaded order PDF: %s", ord_item["pdf_filename"])
            except Exception as exc:
                logger.warning("Failed to download order PDF %s: %s", ord_item["pdf_source_url"], exc)

        summary = (prev_upd or {}).get("summary") or ""
        highlights = (prev_upd or {}).get("highlights") or []
        if pdf_ok:
            summary, highlights = extract_order_pdf_highlights(pdf_dest, ord_item["type"])

        subtitle_map = {
            "order_list": "例行命令清单 (Order List) · 含调卷令与待审案件裁定",
            "misc_order": "特别/临时命令 (Miscellaneous Order)",
            "rules_order": "联邦诉讼规则修订命令 (Rules Order)",
        }
        updates_map[upd_id] = {
            "id": upd_id,
            "type": ord_item["type"],
            "date": ord_item["date"],
            "term": ord_item["term"],
            "title": f"{ord_item['label']} ({ord_item['date'] or ord_item['date_raw']})",
            "subtitle": subtitle_map.get(ord_item["type"], ord_item["label"]),
            "summary": summary or f"Official {ord_item['label']} issued on {ord_item['date'] or ord_item['date_raw']}.",
            "highlights": highlights,
            "docket_number": None,
            "case_id": None,
            "pdf_local_path": pdf_rel if pdf_ok else None,
            "pdf_source_url": ord_item["pdf_source_url"],
        }
        stats["orders_synced"] += 1

    # 6. Sort and serialize outputs
    sorted_cases = sorted(
        merged_cases.values(),
        key=lambda c: (
            0 if c.get("is_landmark") else 1,
            c.get("decided_date") or c.get("argued_date") or c.get("granted_date") or "",
            c.get("term") or "",
            c.get("docket_number") or "",
        ),
        reverse=True,
    )

    sorted_updates = sorted(
        updates_map.values(),
        key=lambda u: (u.get("date") or "", 1 if u.get("type") == "opinion" else 0, u.get("id") or ""),
        reverse=True,
    )

    recent_cases = [c for c in sorted_cases if not c.get("is_landmark")]
    landmark_cases = [c for c in sorted_cases if c.get("is_landmark")]
    decided_count = sum(1 for c in sorted_cases if c.get("status") == "decided")
    pending_count = sum(1 for c in sorted_cases if c.get("status") == "pending")
    dismissed_count = sum(1 for c in sorted_cases if c.get("status") == "dismissed")
    pdf_cached_count = sum(1 for c in sorted_cases if (c.get("pdf") or {}).get("downloaded"))
    zh_count = sum(1 for c in sorted_cases if c.get("summary_zh"))

    # Ensure every case carries canonical issue_areas tags and official SCOTUS public docket link
    for c in sorted_cases:
        areas = classify_issue_areas(c)
        c["issue_areas"] = areas
        c["issue_area"] = areas[0] if areas else None
        docket_no = (c.get("docket_number") or "").strip()
        term_str = str(c.get("term") or "")
        if term_str.isdigit() and int(term_str) >= 2017 and re.match(r"^\d{2}[A-Z]?-\d+$", docket_no):
            c.setdefault("sources", {})["scotus_docket_url"] = (
                f"{SCOTUS_BASE}/docket/docketfiles/html/public/{docket_no}.html"
            )

    now_iso = utc_now_iso()
    cases_payload = {
        "meta": {
            "generated_at": now_iso,
            "terms": sorted({c["term"] for c in recent_cases if c.get("term")}, reverse=True),
            "total_cases": len(sorted_cases),
            "recent_cases_count": len(recent_cases),
            "landmark_count": len(landmark_cases),
            "decided_count": decided_count,
            "pending_count": pending_count,
            "dismissed_count": dismissed_count,
            "pdf_cached_count": pdf_cached_count,
            "zh_summarized_count": zh_count,
            "granted_noted_pdfs": granted_pdfs_meta,
        },
        "cases": sorted_cases,
    }
    updates_payload = {
        "meta": {
            "generated_at": now_iso,
            "total_updates": len(sorted_updates),
        },
        "updates": sorted_updates,
    }

    # Check if substantive data changed compared to disk
    data_changed = (
        stats["cases_changed"] > 0
        or stats["pdfs_downloaded"] > 0
        or len(sorted_updates) != len(existing_updates)
        or not (DATA_DIR / "cases.json").exists()
        or not (DATA_DIR / "updates.json").exists()
    )

    atomic_write_json(DATA_DIR / "cases.json", cases_payload)
    atomic_write_json(DATA_DIR / "updates.json", updates_payload)

    # Automatically rebuild PyMuPDF TOC anchors & sharded full-text PDF index when new PDFs arrive
    if stats["pdfs_downloaded"] > 0 or not (DATA_DIR / "pdf_index" / "manifest.json").exists():
        try:
            import index_pdfs as _index_pdfs

            logger.info("Refreshing PyMuPDF TOC anchors and sharded PDF full-text index...")
            _index_pdfs.main()
            data_changed = True
        except Exception as exc:
            logger.warning("Skipping automatic PDF indexing (%s)", exc)

    atomic_write_json(
        DATA_DIR / "sync_state.json",
        {
            "last_sync_at": now_iso,
            "terms_synced": terms_full,
            "changed": data_changed,
            "stats": stats,
        },
    )

    logger.info(
        "Sync complete! Cases: %d (decided=%d, pending=%d, pdfs=%d), Updates: %d, New PDFs: %d, Changed: %s",
        len(sorted_cases),
        decided_count,
        pending_count,
        pdf_cached_count,
        len(sorted_updates),
        stats["pdfs_downloaded"],
        data_changed,
    )
    print(f"SYNC_CHANGED={'true' if data_changed else 'false'}")
    return data_changed


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Incremental U.S. Supreme Court archive sync tool.")
    p.add_argument(
        "--terms",
        nargs="+",
        help="Specific term years to sync (e.g. 26 25 24). Defaults to current + 2 previous terms.",
    )
    p.add_argument(
        "--max-cases",
        type=int,
        default=0,
        help="Cap total number of recent slip opinions synced (0 = all across target terms).",
    )
    p.add_argument(
        "--max-cases-per-term",
        type=int,
        default=0,
        help="Cap number of recent slip opinions synced per term (0 = all). Ideal for balanced multi-term tests.",
    )
    p.add_argument(
        "--max-granted",
        type=int,
        default=None,
        help="Cap number of pending Granted & Noted cases synced per term.",
    )
    p.add_argument(
        "--max-orders",
        type=int,
        default=24,
        help="Maximum recent Orders of the Court entries to track.",
    )
    p.add_argument(
        "--max-order-pdfs",
        type=int,
        default=12,
        help="Maximum recent Order PDFs to download and cache locally.",
    )
    p.add_argument(
        "--no-order-pdfs",
        action="store_true",
        help="Skip downloading Order PDFs locally.",
    )
    p.add_argument(
        "--delay",
        type=float,
        default=0.55,
        help="Minimum delay in seconds between requests to the same host.",
    )
    p.add_argument(
        "--timeout",
        type=int,
        default=25,
        help="HTTP request timeout in seconds.",
    )
    p.add_argument(
        "--refresh-oyez",
        action="store_true",
        help="Force re-fetching Oyez details even for cached cases.",
    )
    p.add_argument(
        "--force-pdfs",
        action="store_true",
        help="Force re-downloading PDF files even if already cached.",
    )
    return p


if __name__ == "__main__":
    parser = build_arg_parser()
    sync(parser.parse_args())
