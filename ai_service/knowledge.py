"""Knowledge Service ingestion & chunking in Python (OKA-01)."""

from __future__ import annotations

import hashlib
import os
import re
from typing import Any

from . import text_utils

DEFAULT_DOCS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "Business_Documents")


def resolve_docs_dir(custom_dir: str | None = None) -> str:
    return custom_dir or os.environ.get("AI_BUSINESS_DOCS_DIR") or DEFAULT_DOCS_DIR


def parse_front_matter(raw: str) -> tuple[dict[str, Any], str]:
    normalized = str(raw or "").replace("\r\n", "\n")
    m = re.match(r"^---\n([\s\S]*?)\n---\n([\s\S]*)$", normalized)
    if not m:
        return {}, normalized
    yaml_text, body = m.group(1), m.group(2)
    meta: dict[str, Any] = {}

    for line in yaml_text.split("\n"):
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#") or ":" not in trimmed:
            continue
        k, val = trimmed.split(":", 1)
        k = k.strip()
        val = val.strip()
        if val.startswith("[") and val.endswith("]"):
            items = [x.strip().strip('"').strip("'") for x in val[1:-1].split(",")]
            meta[k] = [x for x in items if x]
        else:
            meta[k] = val.strip('"').strip("'")
    return meta, body


def chunk_markdown_body(body: str, doc_title: str) -> list[dict[str, Any]]:
    lines = str(body or "").split("\n")
    sections: list[dict[str, str]] = []
    current_heading = doc_title or "Tổng quan"
    current_ref = "Mục 0"
    buf: list[str] = []

    def flush() -> None:
        content = "\n".join(buf).strip()
        if not content:
            return
        sections.append({
            "section_ref": current_ref,
            "heading": current_heading,
            "content": content,
        })
        buf.clear()

    auto_idx = 1
    for line in lines:
        hm = re.match(r"^(#{2,3})\s+(.+)$", line)
        if hm:
            flush()
            raw_heading = hm.group(2).strip()
            nm = re.match(r"^(\d+(?:\.\d+)*)[.)\s-]+(.+)$", raw_heading)
            if nm:
                current_ref = f"Mục {nm.group(1)}"
            else:
                current_ref = f"Mục {auto_idx}"
                auto_idx += 1
            current_heading = raw_heading
            continue
        buf.append(line)
    flush()

    if not sections and body.strip():
        sections.append({
            "section_ref": "Mục 1",
            "heading": doc_title or "Nội dung chính",
            "content": body.strip(),
        })

    return [
        {
            **sec,
            "content_norm": text_utils.deaccent(f"{sec['heading']}\n{sec['content']}"),
            "chunk_order": idx + 1,
        }
        for idx, sec in enumerate(sections)
    ]


class KnowledgeStore:
    """In-memory index built deterministically from Business_Documents/*.md."""

    def __init__(self, docs_dir: str | None = None) -> None:
        self.docs_dir = resolve_docs_dir(docs_dir)
        self.documents: list[dict[str, Any]] = []
        self.chunks: list[dict[str, Any]] = []
        self.index_version = "empty-0"
        self.sync()

    def sync(self, docs_dir: str | None = None) -> dict[str, Any]:
        target_dir = resolve_docs_dir(docs_dir or self.docs_dir)
        self.docs_dir = target_dir
        if not os.path.isdir(target_dir):
            self.documents = []
            self.chunks = []
            self.index_version = "empty-0"
            return {"total_docs": 0, "total_chunks": 0, "index_version": self.index_version}

        files = sorted(f for f in os.listdir(target_dir) if f.lower().endswith(".md"))
        docs: list[dict[str, Any]] = []
        all_chunks: list[dict[str, Any]] = []
        chunk_id = 1

        for doc_idx, fname in enumerate(files, start=1):
            fp = os.path.join(target_dir, fname)
            with open(fp, "r", encoding="utf-8") as f:
                raw = f.read()
            content_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()
            meta, body = parse_front_matter(raw)

            doc_code = str(meta.get("doc_code") or os.path.splitext(fname)[0]).strip().upper()
            title = str(meta.get("title") or doc_code).strip()
            doc_type_raw = str(meta.get("doc_type") or "OTHER").strip().upper()
            doc_type = doc_type_raw if doc_type_raw in ("POLICY", "SOP", "TEMPLATE", "FAQ", "OTHER") else "OTHER"
            version = str(meta.get("version") or "1.0").strip()
            status_raw = str(meta.get("status") or "DRAFT").strip().upper()
            status = status_raw if status_raw in ("ACTIVE", "SUPERSEDED", "DRAFT") else "DRAFT"
            effective_date = str(meta.get("effective_date") or "2026-01-01").strip()
            classification = str(meta.get("classification") or "INTERNAL").strip()
            roles_raw = meta.get("allowed_roles")
            allowed_roles = (
                [str(r).strip().upper() for r in roles_raw if str(r).strip()]
                if isinstance(roles_raw, list) and roles_raw
                else ["MGR", "ADM"]
            )
            srs_refs = str(meta.get("srs_refs") or "").strip()

            doc_obj = {
                "id": doc_idx,
                "doc_code": doc_code,
                "title": title,
                "doc_type": doc_type,
                "version": version,
                "status": status,
                "effective_date": effective_date,
                "classification": classification,
                "allowed_roles": allowed_roles,
                "srs_refs": srs_refs,
                "source_path": fname,
                "content_hash": content_hash,
            }
            docs.append(doc_obj)

            for ch in chunk_markdown_body(body, title):
                all_chunks.append({
                    "id": chunk_id,
                    "doc_id": doc_idx,
                    "doc_code": doc_code,
                    "doc_title": title,
                    "doc_type": doc_type,
                    "doc_version": version,
                    "doc_status": status,
                    "effective_date": effective_date,
                    "classification": classification,
                    "allowed_roles": allowed_roles,
                    "srs_refs": srs_refs,
                    **ch,
                })
                chunk_id += 1

        self.documents = docs
        self.chunks = all_chunks
        if not docs:
            self.index_version = "empty-0"
        else:
            joined = "|".join(
                f"{d['doc_code']}:{d['version']}:{d['status']}:{d['content_hash']}"
                for d in sorted(docs, key=lambda x: (x["doc_code"], x["version"]))
            )
            digest = hashlib.sha1(joined.encode("utf-8")).hexdigest()[:8]
            self.index_version = f"idx-{len(docs)}-{digest}"

        return {
            "total_docs": len(self.documents),
            "total_chunks": len(self.chunks),
            "index_version": self.index_version,
        }
