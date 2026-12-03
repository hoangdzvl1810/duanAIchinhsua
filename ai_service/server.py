"""Python AI & Agent HTTP Server (ThreadingHTTPServer, Python 3.13 stdlib)."""

from __future__ import annotations

import json
import os
import platform
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

# Support both `python ai_service/server.py` and `python -m ai_service.server`
if __package__ in (None, ""):
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ai_service import gateway, knowledge, oka, sri, waa, waa_agents  # noqa: E402


def create_handler(store: knowledge.KnowledgeStore):
    class AIRequestHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            if os.environ.get("AI_PY_QUIET") == "1":
                return
            sys.stderr.write(f"[ai_service] {self.address_string()} - {format % args}\n")

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _read_json_body(self) -> dict[str, Any]:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if length <= 0 or length > 2_000_000:
                return {}
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
                return parsed if isinstance(parsed, dict) else {}
            except json.JSONDecodeError:
                return {}

        def do_GET(self) -> None:  # noqa: N802
            path = self.path.split("?", 1)[0]
            if path == "/health":
                cfg = gateway.get_config()
                self._send_json(200, {
                    "ok": True,
                    "service": "logistics-ai-python",
                    "python_version": platform.python_version(),
                    "llm_configured": cfg["configured"],
                    "llm_model": cfg["model"] if cfg["configured"] else None,
                    "docs_count": len(store.documents),
                    "chunks_count": len(store.chunks),
                    "index_version": store.index_version,
                    "tools": [t["name"] for t in waa.TOOL_CONTRACTS] + [t["name"] for t in waa_agents.COMMON_TOOL_CONTRACTS],
                    "common_tool_contracts": waa_agents.COMMON_TOOL_CONTRACTS,
                })
                return
            self._send_json(404, {"ok": False, "error": "Not found"})

        def do_POST(self) -> None:  # noqa: N802
            path = self.path.split("?", 1)[0]
            body = self._read_json_body()

            if path == "/v1/sri/analyze":
                raw_text = str(body.get("raw_text") or "")
                if not raw_text.strip():
                    self._send_json(400, {"ok": False, "error": "raw_text is required"})
                    return
                hint = body.get("service_type_hint")
                hint_upper = str(hint).upper() if hint else None
                out = sri.analyze_request_text(raw_text, service_type_hint=hint_upper)
                self._send_json(200, {"ok": True, "data": out})
                return

            if path == "/v1/oka/ask":
                question = str(body.get("question") or "").strip()
                roles = body.get("user_roles")
                user_roles = [str(r).upper() for r in roles] if isinstance(roles, list) else []
                out = oka.ask_knowledge_assistant(store, question, user_roles)
                self._send_json(200, {"ok": True, "data": out})
                return

            if path == "/v1/waa/run":
                raw_text = str(body.get("raw_text") or "")
                if not raw_text.strip():
                    self._send_json(400, {"ok": False, "error": "raw_text is required"})
                    return
                roles = body.get("user_roles")
                user_roles = [str(r).upper() for r in roles] if isinstance(roles, list) else ["SAL"]
                hint = body.get("service_type_hint")
                hint_upper = str(hint).upper() if hint else None
                out = waa.run_completion_agent(store, raw_text, user_roles, service_type_hint=hint_upper)
                self._send_json(200, {"ok": True, "data": out})
                return

            if path == "/v1/waa/02":
                incident_text = str(body.get("incident_text") or "").strip()
                if not incident_text:
                    self._send_json(400, {"ok": False, "error": "incident_text is required"})
                    return
                roles = body.get("user_roles")
                user_roles = [str(r).upper() for r in roles] if isinstance(roles, list) else ["DSP"]
                trip_ctx = body.get("trip_context") if isinstance(body.get("trip_context"), dict) else {}
                out = waa_agents.run_waa02_incident(store, incident_text, trip_ctx, user_roles)
                self._send_json(200, {"ok": True, "data": out})
                return

            if path == "/v1/waa/03":
                complaint_text = str(body.get("complaint_text") or "").strip()
                if not complaint_text:
                    self._send_json(400, {"ok": False, "error": "complaint_text is required"})
                    return
                roles = body.get("user_roles")
                user_roles = [str(r).upper() for r in roles] if isinstance(roles, list) else ["SAL"]
                order_ctx = body.get("order_context") if isinstance(body.get("order_context"), dict) else {}
                out = waa_agents.run_waa03_complaint(store, complaint_text, order_ctx, user_roles)
                self._send_json(200, {"ok": True, "data": out})
                return

            if path == "/v1/waa/04":
                change_req = str(body.get("change_request") or "").strip()
                if not change_req:
                    self._send_json(400, {"ok": False, "error": "change_request is required"})
                    return
                roles = body.get("user_roles")
                user_roles = [str(r).upper() for r in roles] if isinstance(roles, list) else ["SAL"]
                snap = body.get("order_snapshot") if isinstance(body.get("order_snapshot"), dict) else {}
                out = waa_agents.run_waa04_change_analysis(store, change_req, snap, user_roles)
                self._send_json(200, {"ok": True, "data": out})
                return

            if path == "/v1/waa/05":
                roles = body.get("user_roles")
                user_roles = [str(r).upper() for r in roles] if isinstance(roles, list) else ["FIN"]
                metrics = body.get("eod_metrics") if isinstance(body.get("eod_metrics"), dict) else {}
                out = waa_agents.run_waa05_eod_reconciliation(store, metrics, user_roles)
                self._send_json(200, {"ok": True, "data": out})
                return

            if path == "/v1/knowledge/reindex":
                summary = store.sync()
                self._send_json(200, {"ok": True, "data": summary})
                return

            self._send_json(404, {"ok": False, "error": "Not found"})

    return AIRequestHandler


def create_server(
    host: str = "127.0.0.1",
    port: int = 8000,
    docs_dir: str | None = None,
) -> tuple[ThreadingHTTPServer, knowledge.KnowledgeStore]:
    gateway.load_dotenv_if_present()
    store = knowledge.KnowledgeStore(docs_dir=docs_dir)
    server = ThreadingHTTPServer((host, port), create_handler(store))
    return server, store


def main() -> None:
    gateway.load_dotenv_if_present()
    host = os.environ.get("AI_PYTHON_HOST", "127.0.0.1")
    try:
        port = int(os.environ.get("AI_PYTHON_PORT", "8000"))
    except ValueError:
        port = 8000

    server, store = create_server(host=host, port=port)
    cfg = gateway.get_config()
    print(
        f"[ai_service] Python {platform.python_version()} listening on http://{host}:{port} "
        f"(docs={len(store.documents)}, index={store.index_version}, llm={'ON:' + cfg['model'] if cfg['configured'] else 'OFFLINE'})",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
