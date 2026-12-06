"""Optional DeepSeek enhancement for week-file date extraction.

Uses the same OpenAI-compatible client as the chatbot (model deepseek-chat).
The API key is read only from settings / environment — never hard-coded.
Student rosters and personal data must already be scrubbed by the caller.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

from .database import settings
from .extract_schema import (
    SCHEMA_VERSION,
    normalize_item,
    scrub_for_model,
)

_MODEL = "deepseek-chat"
_BASE_URL = "https://api.deepseek.com"

_SYSTEM = (
    "You extract assignment and exam dates from teaching materials for a "
    "Hong Kong VTC course system. Reply with JSON only, matching this shape:\n"
    '{"classified_type":"notes|assignment_brief|exam_schedule",'
    '"items":[{"type":"assignment|exam|notes","name":"string",'
    '"due_at":"ISO-8601 datetime with offset +08:00 when possible",'
    '"venue":"string or empty","confidence":0.0to1.0,'
    '"conflict_type":null|"year"|"time",'
    '"conflict_note":"string","alternate_value":"string","snippet":"short quote"}]}\n'
    "Rules: use Asia/Hong_Kong (+08:00). Prefer the official/later year when "
    "two years appear for the same day. Prefer a specific clock time over 23:59 "
    "when both appear. Do not invent dates. Do not invent student names. "
    "If the text is only a Google Doc / Drive link with no dates, return items=[]."
)


def deepseek_configured() -> bool:
    return bool((getattr(settings, "deepseek_api_key", "") or "").strip())


def enhance_with_deepseek(
    filename: str,
    text: str,
    heuristic: Dict[str, Any],
) -> Dict[str, Any]:
    """Merge DeepSeek suggestions into a heuristic extraction result.

    On any failure or missing key, returns the heuristic result unchanged
    (with enhancement left as-is).
    """
    if not deepseek_configured():
        return heuristic

    cleaned = scrub_for_model(text)
    if len(cleaned.strip()) < 20:
        return heuristic

    try:
        from openai import OpenAI

        client = OpenAI(
            api_key=(settings.deepseek_api_key or "").strip(),
            base_url=_BASE_URL,
        )
        user_payload = {
            "filename": filename,
            "heuristic_classified_type": heuristic.get("classified_type"),
            "heuristic_items": [
                {
                    "type": i.get("type") or i.get("kind"),
                    "name": i.get("name") or i.get("title"),
                    "due_at": i.get("due_at"),
                    "venue": i.get("venue") or i.get("location"),
                    "conflict_type": i.get("conflict_type"),
                    "confidence": i.get("confidence"),
                }
                for i in (heuristic.get("items") or [])
            ],
            "material_text": cleaned,
        }
        response = client.chat.completions.create(
            model=_MODEL,
            messages=[
                {"role": "system", "content": _SYSTEM},
                {
                    "role": "user",
                    "content": (
                        "Extract dates from this teaching material. "
                        "JSON only.\n"
                        + json.dumps(user_payload, ensure_ascii=False)
                    ),
                },
            ],
            response_format={"type": "json_object"},
            max_tokens=1200,
            temperature=0.1,
        )
        content = (response.choices[0].message.content or "").strip()
        parsed = _parse_json(content)
        if not isinstance(parsed, dict):
            return heuristic
        return _merge(heuristic, parsed, filename)
    except Exception:
        # Network / quota / parse errors: keep local heuristics.
        return heuristic


def _parse_json(content: str) -> Optional[dict]:
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", content)
        if not match:
            return None
        try:
            return json.loads(match.group(0))
        except json.JSONDecodeError:
            return None


def _merge(heuristic: Dict[str, Any], model: Dict[str, Any], filename: str) -> Dict[str, Any]:
    classified = model.get("classified_type") or heuristic.get("classified_type")
    model_items = model.get("items") or []
    merged: List[dict] = []
    seen = set()

    def key_of(item: dict) -> tuple:
        return (
            (item.get("kind") or item.get("type") or "").lower(),
            (item.get("title") or item.get("name") or "").strip().lower(),
            str(item.get("due_at") or ""),
        )

    for raw in model_items:
        if not isinstance(raw, dict):
            continue
        raw = {**raw, "_from_model": True}
        item = normalize_item(raw, source_file=filename, classified_type=classified or "")
        if not item.get("due_at") and item.get("type") != "notes":
            continue
        k = key_of(item)
        if k in seen:
            continue
        seen.add(k)
        merged.append(item)

    # Keep heuristic items that the model missed (still useful for confirm).
    for item in heuristic.get("items") or []:
        k = key_of(item)
        if k in seen:
            continue
        seen.add(k)
        merged.append(item)

    out = dict(heuristic)
    out["schema_version"] = SCHEMA_VERSION
    out["classified_type"] = classified or heuristic.get("classified_type")
    if model.get("classified_type"):
        # Keep label in sync when model reclassifies.
        from .extract import CLASS_LABELS

        out["classified_label"] = CLASS_LABELS.get(
            out["classified_type"], out.get("classified_label")
        )
    out["items"] = merged
    out["enhancement"] = "heuristic+deepseek"
    return out
