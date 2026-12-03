"""Python AI Gateway (AI-NFR-01, AI-NFR-02, AI-NFR-06, AI-NFR-07).

Calls OpenAI-compatible HTTP endpoints (9router / OpenAI / Ollama) via urllib.request
with timeout, bounded retry, circuit breaker, and sensitive-data masking.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from typing import Any

DEFAULT_TIMEOUT_MS = 6500
CB_FAILURE_THRESHOLD = 3
CB_OPEN_SECONDS = 60.0

_LOCK = threading.Lock()
_BREAKER = {
    "failures": 0,
    "opened_until": 0.0,
}


def load_dotenv_if_present(env_path: str | None = None) -> None:
    """Minimal .env loader (stdlib only) so python ai_service/server.py reads .env directly."""
    path = env_path or os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env")
    if not os.path.isfile(path):
        return
    try:
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                raw = line.strip()
                if not raw or raw.startswith("#") or "=" not in raw:
                    continue
                k, v = raw.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except OSError:
        pass


def is_enabled(feature: str | None = None) -> bool:
    if os.environ.get("AI_ENABLED") == "0":
        return False
    if feature == "sri" and os.environ.get("AI_SRI_ENABLED") == "0":
        return False
    if feature == "oka" and os.environ.get("AI_OKA_ENABLED") == "0":
        return False
    if feature == "waa" and os.environ.get("AI_WAA_ENABLED") == "0":
        return False
    return True


def get_config() -> dict[str, Any]:
    url = str(os.environ.get("AI_GATEWAY_URL", "")).strip().rstrip("/")
    api_key = str(os.environ.get("AI_GATEWAY_KEY", "")).strip()
    model = str(os.environ.get("AI_MODEL", "gpt-4o-mini")).strip() or "gpt-4o-mini"
    raw_timeout = os.environ.get("AI_TIMEOUT_MS", str(DEFAULT_TIMEOUT_MS))
    try:
        timeout_ms = int(float(raw_timeout))
    except ValueError:
        timeout_ms = DEFAULT_TIMEOUT_MS
    if timeout_ms < 500 or timeout_ms > 30000:
        timeout_ms = DEFAULT_TIMEOUT_MS
    return {
        "url": url,
        "api_key": api_key,
        "model": model,
        "timeout_ms": timeout_ms,
        "configured": bool(url),
    }


def _is_breaker_open() -> bool:
    now = time.time()
    with _LOCK:
        if _BREAKER["opened_until"] > now:
            return True
        if _BREAKER["opened_until"] != 0.0 and _BREAKER["opened_until"] <= now:
            _BREAKER["opened_until"] = 0.0
            _BREAKER["failures"] = 0
        return False


def _record_success() -> None:
    with _LOCK:
        _BREAKER["failures"] = 0
        _BREAKER["opened_until"] = 0.0


def _record_failure() -> None:
    with _LOCK:
        _BREAKER["failures"] += 1
        if _BREAKER["failures"] >= CB_FAILURE_THRESHOLD:
            _BREAKER["opened_until"] = time.time() + CB_OPEN_SECONDS


def reset_breaker_for_test() -> None:
    with _LOCK:
        _BREAKER["failures"] = 0
        _BREAKER["opened_until"] = 0.0


def mask_sensitive_for_log(text: str | None) -> str:
    if not text:
        return ""
    s = str(text)
    s = re.sub(r"\b(\+?\d{2,4})[\s.-]?(\d{3,4})[\s.-]?(\d{3,4})\b", r"\1***\3", s)
    s = re.sub(r"[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})", r"***@\1", s)
    return s[:500]


def call_chat_completion(
    messages: list[dict[str, str]],
    temperature: float = 0.1,
    max_tokens: int = 900,
    json_mode: bool = False,
) -> dict[str, Any]:
    cfg = get_config()
    if not cfg["configured"]:
        return {"ok": False, "content": None, "model": "offline", "error_code": "NOT_CONFIGURED"}
    if _is_breaker_open():
        return {"ok": False, "content": None, "model": cfg["model"], "error_code": "CIRCUIT_OPEN"}

    endpoint = cfg["url"] if cfg["url"].endswith("/chat/completions") else f"{cfg['url']}/chat/completions"
    payload: dict[str, Any] = {
        "model": cfg["model"],
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if json_mode:
        payload["response_format"] = {"type": "json_object"}

    headers = {"Content-Type": "application/json"}
    if cfg["api_key"]:
        headers["Authorization"] = f"Bearer {cfg['api_key']}"

    data_bytes = json.dumps(payload).encode("utf-8")
    timeout_sec = cfg["timeout_ms"] / 1000.0
    last_err = "GATEWAY_ERROR"

    for attempt in range(2):
        req = urllib.request.Request(endpoint, data=data_bytes, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw)
            choices = parsed.get("choices") or []
            text = ""
            if choices and isinstance(choices[0], dict):
                msg = choices[0].get("message") or {}
                text = str(msg.get("content") or "").strip()
            if not text:
                last_err = "EMPTY_RESPONSE"
                _record_failure()
                return {"ok": False, "content": None, "model": cfg["model"], "error_code": last_err}
            _record_success()
            return {"ok": True, "content": text, "model": parsed.get("model") or cfg["model"], "error_code": None}
        except urllib.error.HTTPError as err:
            last_err = f"HTTP_{err.code}"
            if err.code >= 500 and attempt == 0:
                continue
            _record_failure()
            return {"ok": False, "content": None, "model": cfg["model"], "error_code": last_err}
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as err:
            last_err = "TIMEOUT" if isinstance(err, TimeoutError) else "NETWORK_ERROR"
            if attempt == 0:
                continue
            _record_failure()
            return {"ok": False, "content": None, "model": cfg["model"], "error_code": last_err}

    _record_failure()
    return {"ok": False, "content": None, "model": cfg["model"], "error_code": last_err}
