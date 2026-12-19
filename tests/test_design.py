"""The approved palette: both frontends share it, it stays readable, and no blue or violet returns."""

from __future__ import annotations

import colorsys
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
WEB, NEXT = ROOT / "web" / "assets" / "base.css", ROOT / "frontend" / "app" / "globals.css"
# web/ name -> frontend/ name
SHARED = {
    "bg": "background", "text": "foreground", "surface": "card", "raised": "popover", "sunken": "muted", "line": "border", "edge": "input", "muted": "muted-foreground",
    "primary": "primary", "primary-hover": "primary-hover", "on-primary": "primary-foreground", "link": "link", "focus": "ring", "danger": "danger",
    "measured": "measured", "track": "track", "ai": "judged", "ai-bg": "judged-soft", "ai-text": "judged-text", "info-bg": "measured-soft", "info-text": "measured-text",
    "ok": "ok", "ok-bg": "ok-soft", "ok-text": "ok-text", "warn": "warn", "warn-bg": "warn-soft", "warn-text": "warn-text", "bad": "bad", "bad-bg": "bad-soft", "bad-text": "bad-text",
    "neutral-bg": "secondary", "neutral-text": "secondary-foreground", "ink": "ink", "ink-2": "ink-raised", "ink-line": "ink-line", "ink-text": "ink-text", "ink-muted": "ink-muted", "star": "star",
}


def block(path: Path, start: str) -> dict[str, str]:
    css = path.read_text()
    at = css.index(start)
    return dict(re.findall(r"--([a-z0-9-]+): (#[0-9A-Fa-f]{6});", css[at:css.index("}", at)]))


def themes(path: Path, dark: str) -> dict[str, dict[str, str]]:
    light = block(path, ":root {\n")
    return {"light": light, "dark": {**light, **block(path, dark)}}


WEB_THEMES, NEXT_THEMES = themes(WEB, ':root[data-theme="dark"] {'), themes(NEXT, "\n.dark {")


def contrast(a: str, b: str) -> float:
    def light(colour):
        parts = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        r, g, b = (p / 12.92 if p <= 0.03928 else ((p + 0.055) / 1.055) ** 2.4 for p in parts)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b

    hi, lo = sorted((light(a), light(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_both_frontends_use_the_same_values(theme):
    different = {w: (WEB_THEMES[theme][w], NEXT_THEMES[theme][n]) for w, n in SHARED.items() if WEB_THEMES[theme][w] != NEXT_THEMES[theme][n]}
    assert different == {}


def test_the_two_dark_blocks_of_the_live_app_agree():
    assert block(WEB, ':root:not([data-theme="light"]) {') == block(WEB, ':root[data-theme="dark"] {')


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_colours_meet_wcag_aa(theme):
    t = WEB_THEMES[theme]
    text = [(f, b) for f in ("text", "muted", "link") for b in ("bg", "surface", "sunken")]
    text += [("on-primary", "primary"), ("on-primary", "primary-hover"), ("neutral-text", "neutral-bg"), ("ink-text", "ink"), ("ink-muted", "ink")]
    text += [(f"{k}-text", b) for k in ("ok", "warn", "bad", "ai", "info") for b in (f"{k}-bg", "surface")]
    marks = [(f, b) for f in ("edge", "focus", "ai", "ok", "warn", "bad", "measured") for b in ("surface", "bg")]
    low = [(f, b, round(contrast(t[f], t[b]), 2)) for pairs, least in ((text, 4.5), (marks, 3)) for f, b in pairs if contrast(t[f], t[b]) < least]
    assert low == []
    assert contrast("#FFFFFF", t["danger"]) >= 4.5


def test_no_blue_or_violet_anywhere():
    files = [p for p in (ROOT / "web").rglob("*") if p.suffix in (".css", ".js", ".html", ".svg")]
    files += [p for folder in ("app", "components", "features") for p in (ROOT / "frontend" / folder).rglob("*") if p.suffix in (".css", ".tsx", ".ts", ".svg")]
    found = []
    for path in files:
        source = path.read_text()
        for colour in re.findall(r"(?<![&\w])#([0-9A-Fa-f]{6})\b", source):
            hue, _, strength = colorsys.rgb_to_hls(*(int(colour[i:i + 2], 16) / 255 for i in (0, 2, 4)))
            if strength > 0.12 and 170 < hue * 360 < 330:
                found.append(f"{path.relative_to(ROOT)}: #{colour}")
        found += [f"{path.relative_to(ROOT)}: {name}" for name in re.findall(r"\b(?:bg|text|border|fill|stroke|ring|from|to)-(?:blue|indigo|violet|purple|sky|cyan)-\d+", source)]
    assert found == []
