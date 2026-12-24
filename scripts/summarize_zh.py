#!/usr/bin/env python3
"""
Optional Chinese legal summary generator for SCOTUS Archive.

Reads LLM_API_KEY and LLM_BASE_URL (plus optional LLM_MODEL) from environment
variables or project .env file. If unconfigured, exits cleanly (code 0) without error.

Generates structured Chinese summaries (案情、核心宪法/法律争议、多数意见要点、判决意义)
for newly added or updated cases and caches them directly in data/cases.json.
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
    if case.get("holding_summary"):
        parts.append(f"Official Holding Summary:\n{case['holding_summary']}")
    if case.get("facts"):
        parts.append(f"Facts of the Case:\n{case['facts'][:2200]}")
    if case.get("question"):
        parts.append(f"Question Presented:\n{case['question'][:1400]}")
    if case.get("conclusion"):
        parts.append(f"Conclusion / Opinion Summary:\n{case['conclusion'][:2200]}")
    elif case.get("description"):
        parts.append(f"Description:\n{case['description'][:1200]}")

    context = "\n\n".join(parts)
    return (
        "你是一位精通美国宪法与联邦最高法院判例的法学研究者。请根据以下官方与 Oyez 英文材料，"
        "生成严谨、准确、适合法学资料库长期归档阅读的中文摘要。\n"
        "请严格返回合法 JSON（不要包含 Markdown 代码块围栏），字段如下：\n"
        '{\n'
        '  "title_zh": "案件规范中文译名（保留常见音译或机构名，如 某甲诉合众国案）",\n'
        '  "facts_zh": "案情简介（120-260字，清晰交代诉讼起因与下级法院裁决）",\n'
        '  "issue_zh": "核心宪法/法律争议焦点（80-180字，指出具体宪法条款或联邦制定法）",\n'
        '  "majority_points_zh": ["多数意见要点1（若案件仍在审理中则写主要审理看点）", "要点2", "要点3"],\n'
        '  "significance_zh": "裁判影响与法学意义简评（60-140字）"\n'
        '}\n\n'
        f"英文案件资料：\n{context}"
    )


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


def extract_json_object(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("LLM response did not contain a JSON object.")
    return json.loads(cleaned[start : end + 1])


def call_llm(base_url: str, api_key: str, model: str, prompt: str, timeout: int = 60) -> dict[str, Any]:
    endpoint = base_url.rstrip("/") + "/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "temperature": 0.2,
        "messages": [
            {
                "role": "system",
                "content": "You are a precise U.S. Supreme Court legal scholar writing Chinese case briefs in strict JSON.",
            },
            {"role": "user", "content": prompt},
        ],
    }
    resp = requests.post(endpoint, headers=headers, json=payload, timeout=timeout)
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
        "significance_zh": normalize_zh_quotes(str(parsed.get("significance_zh") or "").strip()),
        "model": model,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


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
    model = (os.environ.get("LLM_MODEL") or "gpt-4o-mini").strip()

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
        has_context = bool(c.get("holding_summary") or c.get("facts") or c.get("question") or c.get("conclusion"))
        if not has_context:
            continue
        existing = c.get("summary_zh")
        # Re-summarize if forced, missing, or previously summarized while pending and now decided
        needs_update = (
            args.force
            or not existing
            or (existing.get("source_status") == "pending" and c.get("status") == "decided")
        )
        if needs_update:
            targets.append(c)

    if not targets:
        logger.info("All %d cases already have up-to-date Chinese summaries.", len(cases))
        return

    targets = targets[: args.limit]
    logger.info("Generating Chinese summaries for %d cases using model=%s", len(targets), model)

    succeeded = 0
    for idx, case in enumerate(targets, 1):
        try:
            prompt = build_prompt(case)
            summary = call_llm(base_url, api_key, model, prompt)
            summary["source_status"] = case.get("status")
            case["summary_zh"] = summary
            succeeded += 1
            logger.info("[%d/%d] Summarized: %s -> %s", idx, len(targets), case["name"], summary.get("title_zh"))
            # Persist incrementally so partial runs are never lost
            payload.setdefault("meta", {})["zh_summarized_count"] = sum(
                1 for x in cases if x.get("summary_zh")
            )
            save_cases(payload)
            if idx < len(targets):
                time.sleep(args.delay)
        except Exception as exc:
            logger.error("Failed to summarize %s (%s): %s", case.get("name"), case.get("id"), exc)

    logger.info("Chinese summarization done (%d/%d succeeded).", succeeded, len(targets))


if __name__ == "__main__":
    main()
