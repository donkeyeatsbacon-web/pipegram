#!/usr/bin/env python3
"""Bake data/puzzles.json into tools/standalone.html.in and write one playable file.

The Godot web export cannot be a single file: it needs ~40MB of wasm fetched
over HTTP, and a browser will not serve that from file://. So the standalone
build is a port of scripts/Main.gd onto a 2D canvas, and this script is the
only step between the template and something you can double-click.

    python3 tools/make_standalone.py            # -> build/pipegram.html
    python3 tools/make_standalone.py out.html   # somewhere else
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / "tools" / "standalone.html.in"
PUZZLES = ROOT / "data" / "puzzles.json"
MARKER = "/*__PUZZLES__*/null"


def main() -> int:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "pipegram.html"

    for p in (TEMPLATE, PUZZLES):
        if not p.exists():
            print(f"missing: {p}", file=sys.stderr)
            return 1

    html = TEMPLATE.read_text(encoding="utf-8")
    if MARKER not in html:
        print(f"template has no {MARKER} to replace", file=sys.stderr)
        return 1

    data = json.loads(PUZZLES.read_text(encoding="utf-8"))
    puzzles = data.get("puzzles") or []
    if not puzzles:
        print("data/puzzles.json has no puzzles -- run tools/generate.py", file=sys.stderr)
        return 1
    if "solution" not in puzzles[0]:
        print('data/puzzles.json has no "solution" -- it is from the fittings '
              "generator. Run: heavy python3 tools/generate.py", file=sys.stderr)
        return 1

    # Compact, and with the separators spelled out: the default ", " would add
    # a kilobyte of nothing across 22 puzzles.
    baked = json.dumps(data, separators=(",", ":"), ensure_ascii=True)
    # The payload sits inside a <script>, so it must not be able to close it.
    baked = baked.replace("</", "<\\/")

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html.replace(MARKER, baked), encoding="utf-8")

    kb = out.stat().st_size / 1024.0
    print(f"{out}  ({kb:.1f} KB, {len(puzzles)} puzzles)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
