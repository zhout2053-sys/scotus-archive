#!/usr/bin/env python3
"""
PyMuPDF PDF indexer, Opinion TOC anchor extractor & Precedent Citation Graph builder
for SCOTUS Archive.

For every locally cached Slip Opinion / Landmark PDF in data/cases.json:
1. Detects 1-indexed start page anchors for Syllabus, Opinion of the Court / Per Curiam,
   and every Concurring / Partial Concurring & Dissenting / Dissenting opinion with Justice name.
   Writes `pdf.page_count` and `pdf.sections` into data/cases.json.
2. Extracts top cited U.S. Reports precedents (`Vol. U.S. Page`) and statutory/constitutional
   authorities (`U.S.C. § ...`, Constitutional Amendments & Clauses), writing `case.citations`
   into data/cases.json and a cross-case reverse lookup index `data/citations_index.json`.
3. Builds lightweight Term-sharded full-text page search indexes under `data/pdf_index/`:
   - data/pdf_index/manifest.json (with per-shard `case_ids` for single-case in-PDF search)
   - data/pdf_index/term_2026.json, term_2025_p1.json, ..., term_landmarks.json
   Loaded lazily by the frontend ONLY when the user uses full-text or in-PDF search.
"""

from __future__ import annotations

import json
import logging
import os
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pymupdf

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
CASES_PATH = DATA_DIR / "cases.json"
INDEX_DIR = DATA_DIR / "pdf_index"
CITATIONS_INDEX_PATH = DATA_DIR / "citations_index.json"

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
    "SCALIA": "斯卡利亚",
    "STEVENS": "史蒂文斯",
    "SOUTER": "苏特",
    "REHNQUIST": "伦奎斯特",
    "O'CONNOR": "奥康纳",
    "BLACK": "布莱克",
    "FRANKFURTER": "法兰克福特",
    "VINSON": "文森",
    "GRAY": "格雷",
    "FULLER": "富勒",
    "HARLAN": "哈兰",
}
JUSTICE_NAMES_PAT = "|".join(re.escape(k) for k in JUSTICE_ZH.keys())

# Curated canonical names for frequently cited landmark U.S. Supreme Court precedents
KNOWN_PRECEDENTS: dict[str, str] = {
    "5 U.S. 137": "Marbury v. Madison",
    "17 U.S. 316": "McCulloch v. Maryland",
    "22 U.S. 1": "Gibbons v. Ogden",
    "60 U.S. 393": "Dred Scott v. Sandford",
    "83 U.S. 36": "Slaughter-House Cases",
    "112 U.S. 94": "Elk v. Wilkins",
    "169 U.S. 649": "United States v. Wong Kim Ark",
    "198 U.S. 45": "Lochner v. New York",
    "272 U.S. 52": "Myers v. United States",
    "295 U.S. 602": "Humphrey's Executor v. United States",
    "304 U.S. 64": "Erie Railroad Co. v. Tompkins",
    "304 U.S. 144": "United States v. Carolene Products Co.",
    "307 U.S. 174": "United States v. Miller",
    "323 U.S. 134": "Skidmore v. Swift & Co.",
    "343 U.S. 579": "Youngstown Sheet & Tube Co. v. Sawyer",
    "347 U.S. 483": "Brown v. Board of Education",
    "376 U.S. 254": "New York Times Co. v. Sullivan",
    "381 U.S. 479": "Griswold v. Connecticut",
    "384 U.S. 436": "Miranda v. Arizona",
    "388 U.S. 1": "Loving v. Virginia",
    "389 U.S. 347": "Katz v. United States",
    "395 U.S. 444": "Brandenburg v. Ohio",
    "403 U.S. 602": "Lemon v. Kurtzman",
    "406 U.S. 205": "Wisconsin v. Yoder",
    "410 U.S. 113": "Roe v. Wade",
    "424 U.S. 319": "Mathews v. Eldridge",
    "462 U.S. 919": "INS v. Chadha",
    "463 U.S. 29": "Motor Vehicle Mfrs. Assn. v. State Farm",
    "467 U.S. 837": "Chevron U.S.A. Inc. v. NRDC",
    "478 U.S. 714": "Bowsher v. Synar",
    "487 U.S. 654": "Morrison v. Olson",
    "494 U.S. 872": "Employment Div. v. Smith",
    "504 U.S. 555": "Lujan v. Defenders of Wildlife",
    "505 U.S. 833": "Planned Parenthood v. Casey",
    "508 U.S. 520": "Church of Lukumi Babalu Aye v. Hialeah",
    "514 U.S. 549": "United States v. Lopez",
    "517 U.S. 44": "Seminole Tribe of Fla. v. Florida",
    "521 U.S. 507": "City of Boerne v. Flores",
    "521 U.S. 702": "Washington v. Glucksberg",
    "521 U.S. 898": "Printz v. United States",
    "529 U.S. 120": "FDA v. Brown & Williamson Tobacco Corp.",
    "539 U.S. 558": "Lawrence v. Texas",
    "542 U.S. 507": "Hamdi v. Rumsfeld",
    "549 U.S. 497": "Massachusetts v. EPA",
    "550 U.S. 544": "Bell Atlantic Corp. v. Twombly",
    "554 U.S. 570": "District of Columbia v. Heller",
    "556 U.S. 662": "Ashcroft v. Iqbal",
    "558 U.S. 310": "Citizens United v. FEC",
    "561 U.S. 477": "Free Enterprise Fund v. PCAOB",
    "561 U.S. 742": "McDonald v. Chicago",
    "567 U.S. 519": "NFIB v. Sebelius",
    "570 U.S. 529": "Shelby County v. Holder",
    "576 U.S. 155": "Reed v. Town of Gilbert",
    "576 U.S. 644": "Obergefell v. Hodges",
    "578 U.S. 330": "Spokeo, Inc. v. Robins",
    "588 U.S. 558": "Kisor v. Wilkie",
    "590 U.S. 644": "Bostock v. Clayton County",
    "591 U.S. 197": "Seila Law LLC v. CFPB",
    "593 U.S. 522": "Fulton v. Philadelphia",
    "594 U.S. 413": "TransUnion LLC v. Ramirez",
    "597 U.S. 1": "NYSRPA v. Bruen",
    "597 U.S. 215": "Dobbs v. Jackson Women's Health Org.",
    "597 U.S. 507": "Kennedy v. Bremerton School Dist.",
    "597 U.S. 697": "West Virginia v. EPA",
    "600 U.S. 181": "Students for Fair Admissions v. Harvard",
    "600 U.S. 447": "Groff v. DeJoy",
    "600 U.S. 477": "Biden v. Nebraska",
    "602 U.S. 680": "United States v. Rahimi",
    "603 U.S. 109": "SEC v. Jarkesy",
    "603 U.S. 369": "Loper Bright Enterprises v. Raimondo",
    "603 U.S. 593": "Trump v. United States",
    "603 U.S. 707": "Moody v. NetChoice, LLC",
    "603 U.S. 799": "Corner Post, Inc. v. Board of Governors",
}

US_CITE_RE = re.compile(r"\b(\d{1,3})\s+U\.\s*S\.\s+(\d{1,4})\b")
USC_STATUTE_RE = re.compile(r"\b(\d{1,2})\s+U\.\s*S\.\s*C\.\s*§+\s*(\d+[a-zA-Z0-9-]*)")

CONSTITUTION_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    ("const:1A", "First Amendment (第一修正案)", re.compile(r"\bFirst\s+Amendment\b", re.I)),
    ("const:2A", "Second Amendment (第二修正案)", re.compile(r"\bSecond\s+Amendment\b", re.I)),
    ("const:4A", "Fourth Amendment (第四修正案)", re.compile(r"\bFourth\s+Amendment\b", re.I)),
    ("const:5A", "Fifth Amendment (第五修正案)", re.compile(r"\bFifth\s+Amendment\b", re.I)),
    ("const:6A", "Sixth Amendment (第六修正案)", re.compile(r"\bSixth\s+Amendment\b", re.I)),
    ("const:7A", "Seventh Amendment (第七修正案)", re.compile(r"\bSeventh\s+Amendment\b", re.I)),
    ("const:8A", "Eighth Amendment (第八修正案)", re.compile(r"\bEighth\s+Amendment\b", re.I)),
    ("const:10A", "Tenth Amendment (第十修正案)", re.compile(r"\bTenth\s+Amendment\b", re.I)),
    ("const:11A", "Eleventh Amendment (第十一修正案)", re.compile(r"\bEleventh\s+Amendment\b", re.I)),
    ("const:14A", "Fourteenth Amendment (第十四修正案)", re.compile(r"\bFourteenth\s+Amendment\b", re.I)),
    ("const:ArtI", "Article I (宪法第一条·立法权)", re.compile(r"\bArticle\s+I\b(?!\s*[IVX])")),
    ("const:ArtII", "Article II (宪法第二条·行政权)", re.compile(r"\bArticle\s+II\b(?!\s*[IVX])")),
    ("const:ArtIII", "Article III (宪法第三条·司法权)", re.compile(r"\bArticle\s+III\b")),
    ("const:Citizenship", "Citizenship Clause (公民权条款)", re.compile(r"\bCitizenship\s+Clause\b", re.I)),
    ("const:DueProcess", "Due Process Clause (正当程序条款)", re.compile(r"\bDue\s+Process\s+Clause\b", re.I)),
    ("const:EqualProtection", "Equal Protection Clause (平等保护条款)", re.compile(r"\bEqual\s+Protection\s+Clause\b", re.I)),
    ("const:Commerce", "Commerce Clause (商业条款)", re.compile(r"\bCommerce\s+Clause\b", re.I)),
    ("const:Supremacy", "Supremacy Clause (最高法律条款)", re.compile(r"\bSupremacy\s+Clause\b", re.I)),
    ("const:Appointments", "Appointments Clause (任命条款)", re.compile(r"\bAppointments\s+Clause\b", re.I)),
    ("const:FreeExercise", "Free Exercise Clause (宗教自由行使条款)", re.compile(r"\bFree\s+Exercise\s+Clause\b", re.I)),
    ("const:FreeSpeech", "Free Speech Clause (言论自由条款)", re.compile(r"\bFree\s+Speech\s+Clause\b", re.I)),
    ("const:Establishment", "Establishment Clause (政教分离条款)", re.compile(r"\bEstablishment\s+Clause\b", re.I)),
]

PRECEDING_NAME_RE = re.compile(
    r"([A-Z][A-Za-z0-9'’.\-&]+(?:\s+[A-Za-z0-9'’.\-&]+){0,5}\s+v\.\s+[A-Z][A-Za-z0-9'’.\-&]+(?:\s+[A-Za-z0-9'’.\-&]+){0,5}),\s*$"
)


def clean_page_text(raw: str) -> str:
    """Normalize soft hyphens, hyphenated line breaks, ligatures, and whitespace for clean full-text search."""
    if not raw:
        return ""
    s = (
        raw.replace("\ufb00", "ff")
        .replace("\ufb01", "fi")
        .replace("\ufb02", "fl")
        .replace("\ufb03", "ffi")
        .replace("\ufb04", "ffl")
        .replace("\ue405", "fi")
    )
    s = re.sub(r"[-\u00ad\u2010]\s*\n\s*", "", s)
    s = s.replace("\u00ad", "")
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def normalize_us_cite(raw_cit: str) -> str | None:
    m = US_CITE_RE.search(raw_cit or "")
    if not m:
        return None
    vol, pg = int(m.group(1)), int(m.group(2))
    if vol < 1 or vol > 650 or pg < 1 or pg > 1500:
        return None
    return f"{vol} U.S. {pg}"


def clean_extracted_case_name(raw_name: str) -> str:
    s = raw_name.strip(" ,;()[]")
    # Drop leading signal words like "See ", "E.g., ", "In ", "Cf. "
    s = re.sub(
        r"^(?:See\s+also|See,?\s*e\.g\.,?|See|Cf\.|Accord|Contra|Compare|E\.g\.,?|In|Under|As\s+in|Like|Of|To|For|And|But|Or)\s+",
        "",
        s,
        flags=re.I,
    )
    s = re.sub(r"\s+", " ", s).strip(" ,;()[]")
    if len(s) > 78 or len(s) < 6 or " v. " not in s:
        return ""
    return s


def extract_case_citations(
    pages_payload: list[list[Any]],
    self_cite: str | None,
    archive_cite_map: dict[str, tuple[str, str]],
) -> dict[str, Any]:
    """
    Extract top cited U.S. Reports precedents and U.S.C./Constitutional authorities from
    the cleaned page texts of a single opinion PDF.
    """
    prec_counts: Counter[str] = Counter()
    prec_pages: dict[str, set[int]] = defaultdict(set)
    prec_names: dict[str, Counter[str]] = defaultdict(Counter)

    auth_counts: Counter[str] = Counter()
    auth_pages: dict[str, set[int]] = defaultdict(set)
    auth_meta: dict[str, tuple[str, str]] = {}

    for pg_num, text in pages_payload:
        # Skip the running header Cite as: XXX U. S. YYY on top of each page
        body = re.sub(r"^.{0,140}?Cite\s+as:\s*\d+\s+U\.\s*S\.\s+\d+(?:\s*\(\d{4}\))?", "", text, count=1)

        # 1. U.S. Reports precedent citations
        for m in US_CITE_RE.finditer(body):
            vol, pg = int(m.group(1)), int(m.group(2))
            if vol < 1 or vol > 650 or pg < 1 or pg > 1500:
                continue
            cite_key = f"{vol} U.S. {pg}"
            if self_cite and cite_key == self_cite:
                continue
            prec_counts[cite_key] += 1
            prec_pages[cite_key].add(pg_num)

            # Try to capture case name directly before the citation if not in curated/archive maps
            if cite_key not in KNOWN_PRECEDENTS and cite_key not in archive_cite_map:
                ctx_before = body[max(0, m.start() - 105) : m.start()]
                nm = PRECEDING_NAME_RE.search(ctx_before)
                if nm:
                    cleaned_nm = clean_extracted_case_name(nm.group(1))
                    if cleaned_nm:
                        prec_names[cite_key][cleaned_nm] += 1

        # 2. U.S.C. statutory citations
        for m in USC_STATUTE_RE.finditer(body):
            title, sec = m.group(1), m.group(2)
            label = f"{title} U.S.C. § {sec}"
            key = f"usc:{title}:{sec}"
            auth_counts[key] += 1
            auth_pages[key].add(pg_num)
            auth_meta[key] = (label, "statute")

        # 3. Constitutional amendments & clauses
        for key, label, pat in CONSTITUTION_PATTERNS:
            hits = pat.findall(body)
            if hits:
                auth_counts[key] += len(hits)
                auth_pages[key].add(pg_num)
                auth_meta[key] = (label, "constitution")

    # Build top precedents list (prefer known/named precedents and higher mention counts)
    precedents_out: list[dict[str, Any]] = []
    ranked_precs = sorted(
        prec_counts.items(),
        key=lambda kv: (
            1 if kv[0] in archive_cite_map else 0,
            kv[1],
            1 if kv[0] in KNOWN_PRECEDENTS or prec_names.get(kv[0]) else 0,
        ),
        reverse=True,
    )
    for cite_key, cnt in ranked_precs:
        internal_id = None
        if cite_key in archive_cite_map:
            internal_id, name = archive_cite_map[cite_key]
        elif cite_key in KNOWN_PRECEDENTS:
            name = KNOWN_PRECEDENTS[cite_key]
        elif prec_names.get(cite_key):
            name = prec_names[cite_key].most_common(1)[0][0]
        else:
            name = ""

        # Keep top 14 (require either >=2 mentions, known/archived precedent, or named citation)
        if cnt < 2 and not name and not internal_id:
            continue
        precedents_out.append(
            {
                "cite": cite_key,
                "name": name,
                "count": cnt,
                "pages": sorted(prec_pages[cite_key])[:12],
                "internal_id": internal_id,
            }
        )
        if len(precedents_out) >= 14:
            break

    # Build top statutory/constitutional authorities list (top 10)
    authorities_out: list[dict[str, Any]] = []
    for key, cnt in auth_counts.most_common(10):
        label, kind = auth_meta[key]
        authorities_out.append(
            {
                "key": key,
                "label": label,
                "kind": kind,
                "count": cnt,
                "pages": sorted(auth_pages[key])[:12],
            }
        )

    return {
        "precedents": precedents_out,
        "authorities": authorities_out,
        "_all_prec_counts": prec_counts,
        "_all_prec_pages": prec_pages,
        "_all_prec_names": prec_names,
        "_all_auth_counts": auth_counts,
        "_all_auth_pages": auth_pages,
        "_all_auth_meta": auth_meta,
    }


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

    body_opinion_start = re.compile(
        rf"(?<!\()\b(?:CHIEF\s+JUSTICE|JUSTICE|MR\.\s+CHIEF\s+JUSTICE|MR\.\s+JUSTICE)\s+({JUSTICE_NAMES_PAT})\b\s*"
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
                    rf"\b(?:CHIEF\s+JUSTICE|JUSTICE|MR\.\s+CHIEF\s+JUSTICE|MR\.\s+JUSTICE)\s+({JUSTICE_NAMES_PAT})\b[^.\n]{{0,120}}\b(?:delivered the opinion|announced the judgment)",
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

        # 4. Fallback: running header on subsequent pages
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

    # Build map of normalized citation -> (case_id, name) for internal archive cross-linking
    archive_cite_map: dict[str, tuple[str, str]] = {}
    for c in cases:
        nc = normalize_us_cite(c.get("citation") or "")
        if nc:
            archive_cite_map[nc] = (c["id"], c.get("name") or "")

    # Clean old index shards before regenerating
    INDEX_DIR.mkdir(parents=True, exist_ok=True)
    for old in INDEX_DIR.glob("*.json"):
        old.unlink()

    by_bucket_docs: dict[str, list[dict[str, Any]]] = {}
    total_pdfs = 0
    total_pages = 0
    total_sections = 0

    # Global reverse citation accumulators
    rev_prec_cases: dict[str, list[dict[str, Any]]] = defaultdict(list)
    rev_prec_names: dict[str, Counter[str]] = defaultdict(Counter)
    rev_auth_cases: dict[str, list[dict[str, Any]]] = defaultdict(list)
    rev_auth_meta: dict[str, tuple[str, str]] = {}
    featured_precs: set[str] = set()
    featured_auths: set[str] = set()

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

        # Extract precedent & authority citations for this case
        self_cite = normalize_us_cite(c.get("citation") or "")
        cit_res = extract_case_citations(pages_payload, self_cite, archive_cite_map)
        c["citations"] = {
            "precedents": cit_res["precedents"],
            "authorities": cit_res["authorities"],
        }

        title_zh = (c.get("summary_zh") or {}).get("title_zh") or ""
        case_stub_base = {
            "id": c["id"],
            "n": c.get("name") or "",
            "z": title_zh,
            "d": c.get("docket_number") or "",
            "t": str(c.get("term") or ""),
            "l": bool(c.get("is_landmark")),
        }

        for p_item in cit_res["precedents"]:
            featured_precs.add(p_item["cite"])
        for a_item in cit_res["authorities"]:
            featured_auths.add(a_item["key"])

        for cite_key, cnt in cit_res["_all_prec_counts"].items():
            rev_prec_cases[cite_key].append(
                {
                    **case_stub_base,
                    "c": cnt,
                    "p": sorted(cit_res["_all_prec_pages"][cite_key])[:10],
                }
            )
            if cit_res["_all_prec_names"].get(cite_key):
                rev_prec_names[cite_key].update(cit_res["_all_prec_names"][cite_key])

        for auth_key, cnt in cit_res["_all_auth_counts"].items():
            rev_auth_cases[auth_key].append(
                {
                    **case_stub_base,
                    "c": cnt,
                    "p": sorted(cit_res["_all_auth_pages"][auth_key])[:10],
                }
            )
            rev_auth_meta[auth_key] = cit_res["_all_auth_meta"][auth_key]

        bucket = "landmarks" if c.get("is_landmark") else str(c.get("term") or "other")
        by_bucket_docs.setdefault(bucket, []).append(
            {
                "id": c["id"],
                "d": c.get("docket_number") or "",
                "n": c.get("name") or "",
                "z": title_zh,
                "t": str(c.get("term") or ""),
                "l": bool(c.get("is_landmark")),
                "p": pages_payload,
            }
        )
        total_pdfs += 1
        total_pages += page_count

    # Write sharded full-text JSON files (keep every shard <= 3.5 MB uncompressed)
    MAX_SHARD_BYTES = 3_500_000
    manifest_shards: list[dict[str, Any]] = []
    total_index_bytes = 0

    bucket_order = sorted([b for b in by_bucket_docs.keys() if b != "landmarks"], reverse=True)
    if "landmarks" in by_bucket_docs:
        bucket_order.append("landmarks")

    for bucket in bucket_order:
        docs = by_bucket_docs[bucket]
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
            filename = f"term_{bucket}.json" if len(sub_shards) == 1 else f"term_{bucket}_p{idx}.json"
            shard_path = INDEX_DIR / filename
            sz = atomic_write_json(shard_path, batch, compact=True)
            total_index_bytes += sz
            manifest_shards.append(
                {
                    "term": bucket,
                    "part": idx,
                    "parts": len(sub_shards),
                    "file": filename,
                    "cases": len(batch),
                    "case_ids": [x["id"] for x in batch],
                    "pages": sum(len(x["p"]) for x in batch),
                    "bytes": sz,
                }
            )
            logger.info(
                "Wrote shard %s: %d cases, %d pages, %.2f MB",
                filename,
                len(batch),
                sum(len(x["p"]) for x in batch),
                sz / (1024 * 1024),
            )

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = {
        "generated_at": now_iso,
        "total_pdfs": total_pdfs,
        "total_pages": total_pages,
        "total_bytes": total_index_bytes,
        "shards": manifest_shards,
    }
    atomic_write_json(INDEX_DIR / "manifest.json", manifest, compact=False)

    # Build compact reverse citation lookup index (data/citations_index.json)
    rev_prec_out: dict[str, Any] = {}
    for cite_key, citing_list in rev_prec_cases.items():
        if cite_key not in featured_precs and len(citing_list) < 2 and cite_key not in archive_cite_map:
            continue
        citing_list.sort(key=lambda x: (x["c"], x["t"]), reverse=True)
        internal_id = None
        if cite_key in archive_cite_map:
            internal_id, name = archive_cite_map[cite_key]
        elif cite_key in KNOWN_PRECEDENTS:
            name = KNOWN_PRECEDENTS[cite_key]
        elif rev_prec_names.get(cite_key):
            name = rev_prec_names[cite_key].most_common(1)[0][0]
        else:
            name = ""
        rev_prec_out[cite_key] = {
            "cite": cite_key,
            "name": name,
            "internal_id": internal_id,
            "total_cases": len(citing_list),
            "total_mentions": sum(x["c"] for x in citing_list),
            "cases": citing_list,
        }

    rev_auth_out: dict[str, Any] = {}
    for auth_key, citing_list in rev_auth_cases.items():
        if auth_key not in featured_auths and len(citing_list) < 2:
            continue
        citing_list.sort(key=lambda x: (x["c"], x["t"]), reverse=True)
        label, kind = rev_auth_meta[auth_key]
        rev_auth_out[auth_key] = {
            "key": auth_key,
            "label": label,
            "kind": kind,
            "total_cases": len(citing_list),
            "total_mentions": sum(x["c"] for x in citing_list),
            "cases": citing_list,
        }

    cit_idx_payload = {
        "generated_at": now_iso,
        "precedents_count": len(rev_prec_out),
        "authorities_count": len(rev_auth_out),
        "precedents": rev_prec_out,
        "authorities": rev_auth_out,
    }
    cit_idx_bytes = atomic_write_json(CITATIONS_INDEX_PATH, cit_idx_payload, compact=True)

    # Persist updated pdf.sections, pdf.page_count & citations back into data/cases.json
    data.setdefault("meta", {})["pdf_indexed_count"] = total_pdfs
    data["meta"]["pdf_total_pages"] = total_pages
    data["meta"]["precedents_indexed_count"] = len(rev_prec_out)
    data["meta"]["authorities_indexed_count"] = len(rev_auth_out)
    atomic_write_json(CASES_PATH, data, compact=False)

    logger.info(
        "PDF indexing complete: %d PDFs, %d pages, %d TOC anchors, %.2f MB across %d shards | "
        "Citations index: %d precedents, %d authorities (%.2f MB).",
        total_pdfs,
        total_pages,
        total_sections,
        total_index_bytes / (1024 * 1024),
        len(manifest_shards),
        len(rev_prec_out),
        len(rev_auth_out),
        cit_idx_bytes / (1024 * 1024),
    )


if __name__ == "__main__":
    main()
