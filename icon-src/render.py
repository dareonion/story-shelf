"""Render icon-src/icon.svg to the app's three PNG icons with Chromium (ImageMagick's SVG renderer
mishandles transforms). Run: uv run python icon-src/render.py"""
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
svg = (ROOT / "icon-src/icon.svg").read_text()
with sync_playwright() as p:
    browser = p.chromium.launch()
    for name, size in {"icon-512.png": 512, "icon-192.png": 192, "apple-touch-icon.png": 180}.items():
        page = browser.new_page(viewport={"width": size, "height": size})
        page.set_content(f"<style>html,body{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{svg}")
        page.screenshot(path=str(ROOT / "app/icons" / name), omit_background=False)
        page.close()
    browser.close()
