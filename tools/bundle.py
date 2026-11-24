#!/usr/bin/env python3
"""Inline css/ and js/ into one self-contained HTML file: dist/finplan.html.

Usage:  python3 tools/bundle.py
The result can be emailed, put on a USB stick or opened by double-click; it needs no server or internet.
"""
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent.parent
html = (root / "index.html").read_text(encoding="utf-8")


def read(rel):
    return (root / rel).read_text(encoding="utf-8")


def inline_css(match):
    return "<style>\n" + read(match.group(1)) + "\n</style>"


def inline_js(match):
    code = read(match.group(1))
    if "</script" in code.lower():
        sys.exit(f"{match.group(1)} contains '</script'; escape it before bundling")
    return "<script>\n" + code + "\n</script>"


html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', inline_css, html)
html = re.sub(r'<script src="([^"]+)"></script>', inline_js, html)

out = root / "dist"
out.mkdir(exist_ok=True)
(out / "finplan.html").write_text(html, encoding="utf-8")
print(f"wrote {out / 'finplan.html'} ({len(html) / 1024:.0f} KB)")
