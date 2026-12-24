#!/usr/bin/env python3
"""
Optional Chinese legal summary generator for SCOTUS Archive.

Reads LLM_API_KEY and LLM_BASE_URL (plus optional LLM_MODEL) from environment
variables or project .env file. Supports any OpenAI-compatible API
(DeepSeek, OpenAI, Qwen/DashScope, Zhipu GLM, Moonshot, OpenRouter, etc.).
If unconfigured, exits cleanly (code 0) without error.

Automatically extracts grounded Syllabus & separate-opinion excerpts directly
from locally cached Slip Opinion PDFs via PyMuPDF when available, so even
brand-new opinions (before Oyez updates) receive accurate Chinese legal briefs
and `separate_opinions_zh` summaries.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

try:
    import pymupdf
except ImportError:
    pymupdf = None  # type: ignore[assignment]

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT_DIR / "data" / "cases.json"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("summarize_zh")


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


def normalize_zh_quotes(text: str) -> str:
    """Replace straight ASCII double quotes with Chinese curly double quotes (“”)."""
    if not text or '"' not in text:
        return text
    out = []
    open_quote = True
    for ch in text:
        if ch == '"':
            out.append("“" if open_quote else "”")
            open_quote = not open_quote
        else:
            out.append(ch)
    return "".join(out)


def extract_pdf_context_excerpts(case: dict[str, Any]) -> tuple[str, list[str]]:
    """
    Extract Syllabus/first-pages text and per-Justice separate-opinion excerpts
    directly from the locally cached Slip Opinion PDF using PyMuPDF.
    """
    if pymupdf is None:
        return "", []
    pdf_meta = case.get("pdf") or {}
    rel = pdf_meta.get("local_path")
    if not rel or not pdf_meta.get("downloaded"):
        return "", []
    pdf_path = ROOT_DIR / "public" / rel
    if not pdf_path.exists():
        return "", []

    syllabus_excerpt = ""
    sep_excerpts: list[str] = []
    try:
        doc = pymupdf.open(str(pdf_path))
        sections = pdf_meta.get("sections") or []

        # 1. Syllabus excerpt (useful for brand-new slip opinions before Oyez facts/conclusion exist)
        syl_sec = next((s for s in sections if s.get("type") == "syllabus"), None)
        start_idx = max(0, (syl_sec["page"] - 1) if syl_sec else 0)
        syl_chunks = []
        for idx in range(start_idx, min(len(doc), start_idx + 3)):
            t = re.sub(r"[-\u00ad]\s*\n\s*", "", doc[idx].get_text("text") or "")
            t = re.sub(r"\s+", " ", t).strip()
            if t:
                syl_chunks.append(t)
        syllabus_excerpt = " ".join(syl_chunks)[:3200]

        # 2. Separate concurring / partial / dissenting opinion excerpts
        sep_secs = [s for s in sections if s.get("type") in ("concurrence", "partial", "dissent")]
        for s in sep_secs[:6]:
            pg_idx = max(0, int(s.get("page", 1)) - 1)
            chunks = []
            for p_i in range(pg_idx, min(len(doc), pg_idx + 2)):
                t = re.sub(r"[-\u00ad]\s*\n\s*", "", doc[p_i].get_text("text") or "")
                t = re.sub(r"\s+", " ", t).strip()
                if t:
                    chunks.append(t)
            joined = " ".join(chunks)[:1600]
            if joined:
                sep_excerpts.append(f"[{s.get('label')} — P.{s.get('page')}]:\n{joined}")
        doc.close()
    except Exception as exc:
        logger.debug("PDF excerpt extraction skipped for %s: %s", case.get("id"), exc)

    return syllabus_excerpt, sep_excerpts


def build_prompt(case: dict[str, Any]) -> str:
    status = case.get("status", "unknown")
    decision = case.get("decision") or {}
    vote_info = decision.get("vote_ratio") or "未知"
    author = case.get("author") or "待定"

    parts = [
        f"Case Name: {case.get('name', '')}",
        f"Term: October Term {case.get('term', '')} | Docket: {case.get('docket_number', '')}",
        f"Status: {status} | Author: {author} | Vote: {vote_info}",
    ]
    if case.get("citation"):
        parts.append(f"Citation: {case['citation']}")
    if case.get("lower_court"):
        parts.append(f"Lower Court: {case['lower_court']}")
    if decision.get("alignment_note"):
        parts.append(f"Official Syllabus Vote Alignment:\n{decision['alignment_note']}")
    elif decision.get("votes"):
        sep_lines = [
            f"- {v.get('name')}: vote={v.get('vote')}, opinion_type={v.get('opinion_type')}, joining={v.get('joining')}"
            for v in decision["votes"]
        ]
        parts.append("Vote Breakdown:\n" + "\n".join(sep_lines))

    if case.get("holding_summary"):
        parts.append(f"Official Holding Summary:\n{case['holding_summary']}")
    if case.get("facts"):
        parts.append(f"Facts of the Case:\n{case['facts'][:2400]}")
    if case.get("question"):
        parts.append(f"Question Presented:\n{case['question'][:1600]}")
    if case.get("conclusion"):
        parts.append(f"Conclusion / Opinion Summary:\n{case['conclusion'][:2600]}")
    elif case.get("description"):
        parts.append(f"Description:\n{case['description'][:1200]}")

    # Enrich with real PyMuPDF Syllabus & separate opinion excerpts for decided PDFs
    syl_excerpt, sep_excerpts = extract_pdf_context_excerpts(case)
    if syl_excerpt and (not case.get("facts") or not case.get("conclusion")):
        parts.append(f"Official Slip Opinion Syllabus Excerpt:\n{syl_excerpt}")
    if sep_excerpts:
        parts.append("Separate Opinions PDF Excerpts:\n" + "\n\n".join(sep_excerpts))

    context = "\n\n".join(parts)
    return (
        "你是一位精通美国宪法、联邦制定法与美国联邦最高法院判例的法学研究者。请根据以下官方与 Oyez 英文材料，"
        "生成高度严谨、精准、适合法学资料库长期归档阅读的结构化中文摘要。\n\n"
        "【严格学术写作规范】\n"
        "1. 程序节点必须忠实于原文：明确区分 certiorari before judgment（判决前直接调卷受理）与经巡回上诉法院终审后再调卷受理，"
        "严禁将未经过巡回法院终审的案件笼统改写为“经上诉法院审理后”。\n"
        "2. 具体法案与宪法条款必须具名：必须直接写出所涉联邦制定法全称或通行简称（如《宗教土地使用与被收容者法案》（RLUIPA）、"
        "《1988年视频隐私保护法》（VPPA）、《联邦空缺改革法》（FVRA）、第十四修正案公民权条款、第一修正案自由行使条款等），"
        "严禁使用“联邦土地使用保护法律”“相关联邦法律”等模糊泛称。\n"
        "3. 协同与异议意见模块（separate_opinions_zh）：若案件存在协同意见（Concurring）、部分协同/部分异议（Concurring in part / Dissenting in part）"
        "或异议意见（Dissenting），必须在 separate_opinions_zh 数组中逐条概括每位单独撰文大法官的姓名、意见类型与核心学理分歧；"
        "若为全票一致且无任何单独意见（或审理中案件），则输出空数组 []。\n"
        "4. 标点规范：中文正文一律使用中文弯引号“”和书名号《》，严禁混用英文直引号 \"。\n"
        "5. 严禁编造原文中不存在的事实、法条或大法官意见。\n\n"
        "请严格返回合法 JSON（不要包含 Markdown 代码块围栏），字段如下：\n"
        "{\n"
        '  "title_zh": "案件规范中文译名（如：特朗普诉芭芭拉案）",\n'
        '  "facts_zh": "案情简介（120-260字，忠实交代诉讼起因、审级与程序节点）",\n'
        '  "issue_zh": "核心宪法/法律争议焦点（80-180字，具名写出具体宪法条款与联邦制定法）",\n'
        '  "majority_points_zh": ["多数意见要点1（若案件审理中则写主要审理看点）", "要点2", "要点3"],\n'
        '  "separate_opinions_zh": [\n'
        '    {\n'
        '      "justice": "大法官中文名（英文姓氏）",\n'
        '      "type": "协同意见 | 部分协同/部分异议 | 异议意见",\n'
        '      "summary": "概括该大法官的核心学理分歧、论证路径及联署情况（70-150字）"\n'
        "    }\n"
        "  ],\n"
        '  "significance_zh": "裁判影响与法学意义简评（60-140字）"\n'
        "}\n\n"
        f"英文案件资料：\n{context}"
    )


def extract_json_object(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("LLM response did not contain a JSON object.")
    return json.loads(cleaned[start : end + 1])


def normalize_separate_opinions(raw: Any) -> list[dict[str, str]]:
    if not raw or not isinstance(raw, list):
        return []
    out: list[dict[str, str]] = []
    for item in raw:
        if isinstance(item, dict):
            justice = normalize_zh_quotes(str(item.get("justice") or "").strip())
            op_type = normalize_zh_quotes(str(item.get("type") or "单独意见").strip())
            summary = normalize_zh_quotes(str(item.get("summary") or "").strip())
            if justice and summary:
                out.append({"justice": justice, "type": op_type, "summary": summary})
        elif isinstance(item, str) and item.strip():
            out.append({"justice": "单独意见", "type": "协同/异议", "summary": normalize_zh_quotes(item.strip())})
    return out


def resolve_chat_endpoint(base_url: str) -> str:
    url = base_url.rstrip("/")
    if url.endswith("/chat/completions"):
        return url
    return url + "/chat/completions"


def call_llm(
    base_url: str,
    api_key: str,
    model: str,
    prompt: str,
    source_status: str,
    timeout: int = 90,
    max_retries: int = 3,
) -> dict[str, Any]:
    endpoint = resolve_chat_endpoint(base_url)
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "temperature": 0.15,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are a precise U.S. Supreme Court legal scholar writing Chinese case briefs "
                    "in strict JSON with exact statutory citations, procedural fidelity, and Chinese punctuation."
                ),
            },
            {"role": "user", "content": prompt},
        ],
    }

    last_exc: Exception | None = None
    for attempt in range(1, max_retries + 1):
        try:
            resp = requests.post(endpoint, headers=headers, json=payload, timeout=timeout)
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_retries:
                wait = 2.5 * attempt
                logger.warning("LLM HTTP %d (attempt %d/%d), retrying in %.1fs...", resp.status_code, attempt, max_retries, wait)
                time.sleep(wait)
                continue
            resp.raise_for_status()
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            parsed = extract_json_object(content)
            return {
                "title_zh": normalize_zh_quotes(str(parsed.get("title_zh") or "").strip()),
                "facts_zh": normalize_zh_quotes(str(parsed.get("facts_zh") or "").strip()),
                "issue_zh": normalize_zh_quotes(str(parsed.get("issue_zh") or "").strip()),
                "majority_points_zh": [
                    normalize_zh_quotes(str(x).strip()) for x in (parsed.get("majority_points_zh") or []) if str(x).strip()
                ],
                "separate_opinions_zh": normalize_separate_opinions(parsed.get("separate_opinions_zh")),
                "significance_zh": normalize_zh_quotes(str(parsed.get("significance_zh") or "").strip()),
                "source_status": source_status,
                "model": model,
                "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
        except Exception as exc:
            last_exc = exc
            if attempt < max_retries:
                wait = 2.5 * attempt
                logger.warning("LLM call error (%s), retry %d/%d in %.1fs...", exc, attempt, max_retries, wait)
                time.sleep(wait)
    assert last_exc is not None
    raise last_exc


def save_cases(payload: dict[str, Any]) -> None:
    tmp = DATA_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, DATA_PATH)


def main() -> None:
    parser = argparse.ArgumentParser(description="Optional OpenAI-compatible Chinese summary generator.")
    parser.add_argument("--limit", type=int, default=20, help="Max cases to summarize in one run.")
    parser.add_argument("--force", action="store_true", help="Regenerate summaries even if cached.")
    parser.add_argument("--delay", type=float, default=0.8, help="Delay in seconds between LLM calls.")
    args = parser.parse_args()

    load_dotenv_file(ROOT_DIR / ".env")
    api_key = (os.environ.get("LLM_API_KEY") or "").strip()
    base_url = (os.environ.get("LLM_BASE_URL") or "").strip()
    model = (os.environ.get("LLM_MODEL") or "deepseek-chat").strip()

    if not api_key or not base_url:
        logger.info("LLM_API_KEY or LLM_BASE_URL not configured; skipping Chinese summarization silently.")
        return

    if not DATA_PATH.exists():
        logger.warning("%s not found; run scripts/sync_scotus.py first.", DATA_PATH)
        return

    payload = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    cases: list[dict[str, Any]] = payload.get("cases", [])

    targets = []
    for c in cases:
        has_pdf = bool((c.get("pdf") or {}).get("downloaded"))
        has_context = bool(c.get("holding_summary") or c.get("facts") or c.get("question") or c.get("conclusion") or has_pdf)
        if not has_context:
            continue
        existing = c.get("summary_zh")
        needs_update = (
            args.force
            or not existing
            or (existing.get("source_status") == "pending" and c.get("status") == "decided")
            or (c.get("status") == "decided" and "separate_opinions_zh" not in existing)
        )
        if needs_update:
            targets.append(c)

    if not targets:
        logger.info("All %d cases already have up-to-date Chinese summaries.", len(cases))
        return

    targets = targets[: max(1, args.limit)]
    logger.info("Generating Chinese summaries for %d cases using model %s...", len(targets), model)

    updated = 0
    for idx, c in enumerate(targets, 1):
        try:
            prompt = build_prompt(c)
            summary = call_llm(base_url, api_key, model, prompt, source_status=c.get("status", "unknown"))
            c["summary_zh"] = summary
            updated += 1
            logger.info("[%d/%d] Summarized %s (%s)", idx, len(targets), c["id"], summary.get("title_zh", ""))
            save_cases(payload)
        except Exception as exc:
            logger.error("[%d/%d] Failed to summarize %s: %s", idx, len(targets), c["id"], exc)
        if idx < len(targets):
            time.sleep(args.delay)

    if updated > 0:
        payload.setdefault("meta", {})["zh_summarized_count"] = sum(1 for c in cases if c.get("summary_zh"))
        save_cases(payload)
        logger.info("Successfully generated %d Chinese summaries.", updated)


if __name__ == "__main__":
    main()
