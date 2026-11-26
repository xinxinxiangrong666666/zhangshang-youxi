"""Capture in-play frames so the effects layer can be reviewed by eye.

The engine moves on a real clock, so three shots are taken ~0.4s apart and
stitched into one sheet. Run: python -B tests/shots.py dist/index.html
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from PIL import Image

EDGE = r"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
OUT = Path("C:/Users/Admin1/AppData/Local/hermes/cache/scratch/zhangshang-v5-browser")


def main(path: str) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    url = Path(path).resolve().as_uri() + "?qa=1"
    shots = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=EDGE, headless=True)
        page = browser.new_page(viewport={"width": 390, "height": 844})
        page.goto(url)
        page.wait_for_function("() => window.__qa?.phase === 'home'", timeout=30000)
        # The audio decode needs a real gesture; a click on the primary entry is
        # the same path a player takes, so the tutorial/loading chain completes.
        page.evaluate("() => localStorage.setItem('zsyx4.help', 'true')")
        page.evaluate("() => document.querySelector('[data-a=\"library\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'menu'", timeout=30000)
        page.evaluate("() => document.querySelector('[data-song=\"track03\"]').click()")
        page.evaluate("() => document.querySelector('[data-a=\"play\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'playing'", timeout=60000)
        page.evaluate("() => window.__qa.manual(0)")

        # Manual clock: step forward, hit a few notes for real feedback events.
        for step in (3.2, 3.9, 4.6, 5.3, 6.0):
            page.evaluate(f"() => window.__qa.step({step})")
            page.wait_for_timeout(120)
            file = OUT / f"play-{step:.1f}.png"
            page.screenshot(path=str(file))
            shots.append(file)

        # Results screen for the ending layout. Manual steps move the clock, so
        # hand the remaining notes to the same helper the other journeys use.
        page.evaluate("() => window.__qa.manual(0)")
        page.evaluate("() => window.__qa.perfect()")
        page.wait_for_function("() => ['interlude', 'results'].includes(window.__qa.phase)", timeout=30000)
        page.wait_for_timeout(400)
        result = OUT / "play-results.png"
        page.screenshot(path=str(result))
        shots.append(result)
        browser.close()

    # Stitch the five play frames into one review sheet.
    images = [Image.open(file) for file in shots[:-1]]
    width = sum(image.width for image in images)
    height = max(image.height for image in images)
    sheet = Image.new("RGB", (width, height), "#150d09")
    offset = 0
    for image in images:
        sheet.paste(image, (offset, 0))
        offset += image.width
    sheet.save(OUT / "play-sheet.png")
    print(OUT / "play-sheet.png")
    print(result)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "dist/index.html"))
