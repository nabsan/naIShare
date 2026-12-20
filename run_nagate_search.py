from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys


def main() -> int:
    payload: dict[str, object] = {}
    if len(sys.argv) > 1:
        try:
            payload = json.loads(sys.argv[-1])
        except json.JSONDecodeError:
            print(json.dumps({"status": "error", "message": "Expected JSON payload."}, ensure_ascii=False))
            return 2

    query = str(payload.get("query", "")).strip()
    if not query:
        print(json.dumps({"status": "error", "message": "query is required"}, ensure_ascii=False))
        return 2

    top_k_raw = payload.get("topK", 5)
    try:
        top_k = int(top_k_raw)
    except (TypeError, ValueError):
        top_k = 5
    top_k = max(1, min(top_k, 20))

    root = Path(__file__).resolve().parent
    command = ["npm.cmd", "run", "search", "--", query, "--topK", str(top_k), "--json"]
    completed = subprocess.run(
        command,
        cwd=root,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )

    if completed.stdout:
        sys.stdout.write(completed.stdout)
    if completed.stderr:
        sys.stderr.write(completed.stderr)
    return completed.returncode


if __name__ == "__main__":
    raise SystemExit(main())
