"""Vietnamese text normalization & tokenization utilities (zero external deps)."""

from __future__ import annotations

import re
import unicodedata

_VIET_DIACRITICS_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]",
    re.IGNORECASE,
)


def deaccent(text: str | None) -> str:
    if text is None:
        return ""
    s = str(text).replace("đ", "d").replace("Đ", "D")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = unicodedata.normalize("NFC", s).lower()
    return re.sub(r"\s+", " ", s).strip()


def key(text: str | None) -> str:
    s = deaccent(text)
    s = re.sub(r"[^a-z0-9 ]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def has_vietnamese_diacritics(text: str | None) -> bool:
    return bool(_VIET_DIACRITICS_RE.search(str(text or "")))


def is_word_char(ch: str) -> bool:
    return ch.isalnum()
