"""Ad-hoc probe for the 5.1 story flow: choices -> gong -> investigate -> cards -> act -> ending.

Run: python -B tests/probe_story51.py dist/index.html
Prints every phase transition and any page error so a broken integration shows
up immediately instead of being masked by a passing 5.0 journey.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

EDGE = r"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"


def main(path: str) -> int:
    url = Path(path).resolve().as_uri() + "?qa=1"
    errors: list[str] = []
    phases: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=EDGE, headless=True)
        page = browser.new_page(viewport={"width": 390, "height": 844})
        page.on("pageerror", lambda exc: errors.append(f"pageerror: {exc}"))
        page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)
        page.goto(url)
        page.wait_for_function("() => window.__qa && window.__qa.phase === 'home'", timeout=30000)

        def note(tag: str) -> None:
            phase = page.evaluate("() => window.__qa.phase")
            phases.append(f"{tag}={phase}")
            print(f"[{tag}] phase={phase}")

        # ---- story: decision 1 -------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"story\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'event'", timeout=15000)
        note("story-open")
        page.evaluate("() => document.querySelectorAll('[data-choice]')[0].click()")
        page.wait_for_function("() => window.__qa.phase === 'reply'", timeout=10000)
        note("decision-1")
        state = page.evaluate("() => window.__qa.run.state")
        print("state after d1:", json.dumps({k: state[k] for k in ('trust', 'boss', 'courage')}, ensure_ascii=False))

        # ---- gong warm-up ------------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"next\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'gong'", timeout=15000)
        note("gong")
        page.evaluate("() => document.querySelector('[data-a=\"demo\"]').click()")
        page.wait_for_function("() => document.getElementById('gong-text')?.textContent.includes('轮到你了')", timeout=20000)
        for pad in (0, 2, 1):
            page.evaluate(f"() => document.querySelector('[data-pad=\"{pad}\"]').click()")
            page.wait_for_timeout(180)
        page.wait_for_function("() => window.__qa.phase === 'gongdone'", timeout=10000)
        note("gong-done")
        print("build after gong:", page.evaluate("() => window.__qa.run.stats.build"))

        def skip_tutorial() -> None:
            """The first run shows the one-time 教学 card; dismiss it if present."""
            if page.evaluate("() => window.__qa.phase") == 'tutorial':
                page.evaluate("() => document.querySelector('[data-a=\"go\"]').click()")

        # ---- investigate -------------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"next\"]').click()")
        page.wait_for_timeout(500)
        skip_tutorial()
        page.wait_for_timeout(500)
        skip_tutorial()
        page.wait_for_function("() => window.__qa.phase === 'investigate'", timeout=15000)
        note("investigate")
        for clue in ("bill", "sleeve", "gong"):
            page.evaluate(f"() => document.querySelector('[data-clue=\"{clue}\"]').click()")
            page.wait_for_function("() => window.__qa.phase === 'clue'", timeout=10000)
            page.evaluate("() => document.querySelector('[data-a=\"back\"]').click()")
            page.wait_for_function("() => window.__qa.phase === 'investigate'", timeout=10000)
        state = page.evaluate("() => window.__qa.run.state")
        print("clues:", state["clues"], "trust:", state["trust"], "courage:", state["courage"])

        # ---- cards + act 1 -----------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"next\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'cards'", timeout=15000)
        note("cards-0")
        cards = page.evaluate("() => [...document.querySelectorAll('[data-card]')].map(b => b.dataset.card)")
        print("offered round 0:", cards)
        page.evaluate(f"() => document.querySelector('[data-card=\"{cards[0]}\"]').click()")
        page.evaluate("() => document.querySelector('[data-a=\"confirm\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'playing'", timeout=30000)
        note("playing-1")
        page.evaluate("() => window.__qa.perfect()")
        page.wait_for_function("() => window.__qa.phase === 'interlude'", timeout=30000)
        note("act-1-done")

        # ---- decision 2 --------------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"next\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'event'", timeout=15000)
        note("decision-2")
        page.evaluate("() => document.querySelectorAll('[data-choice]')[0].click()")
        page.wait_for_function("() => window.__qa.phase === 'reply'", timeout=10000)

        # ---- cards + act 2 -----------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"next\"]').click()")
        page.wait_for_timeout(600)
        if page.evaluate("() => window.__qa.phase") == 'tutorial':
            page.evaluate("() => document.querySelector('[data-a=\"go\"]').click()")
            page.wait_for_function("() => window.__qa.phase === 'cards'", timeout=15000)
        page.evaluate("() => document.querySelectorAll('[data-card]')[0].click()")
        page.evaluate("() => document.querySelector('[data-a=\"confirm\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'playing'", timeout=30000)
        page.evaluate("() => window.__qa.perfect()")
        page.wait_for_function("() => window.__qa.phase === 'interlude'", timeout=30000)
        note("act-2-done")

        # ---- decision 3 (finale) ----------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"next\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'event'", timeout=15000)
        note("decision-3")
        locked = page.evaluate("() => [...document.querySelectorAll('[data-choice]')].map(b => ({text: b.innerText.split('\\n')[0], disabled: b.disabled}))")
        print("finale choices:", json.dumps(locked, ensure_ascii=False))
        page.evaluate("() => document.querySelectorAll('[data-choice]')[0].click()")
        page.wait_for_function("() => window.__qa.phase === 'reply'", timeout=10000)

        # ---- act 3 + ending ----------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"next\"]').click()")
        page.wait_for_timeout(600)
        if page.evaluate("() => window.__qa.phase") == 'tutorial':
            page.evaluate("() => document.querySelector('[data-a=\"go\"]').click()")
            page.wait_for_function("() => window.__qa.phase === 'cards'", timeout=15000)
        page.evaluate("() => document.querySelectorAll('[data-card]')[0].click()")
        page.evaluate("() => document.querySelector('[data-a=\"confirm\"]').click()")
        page.wait_for_function("() => window.__qa.phase === 'playing'", timeout=30000)
        page.evaluate("() => window.__qa.perfect()")
        page.wait_for_function("() => window.__qa.phase === 'results'", timeout=30000)
        note("results")
        snapshot = page.evaluate("() => window.__qa.snapshot()")
        print("ending:", snapshot["ending"], "| stats:", json.dumps({k: snapshot["stats"][k] for k in ('perfect', 'miss', 'phrases', 'build')}, ensure_ascii=False))

        # ---- choice review -----------------------------------------------------
        page.evaluate("() => document.querySelector('[data-a=\"path\"]')?.click()")
        page.wait_for_function("() => window.__qa.phase === 'results' || document.getElementById('overlay').innerText.includes('这一晚')", timeout=10000)
        review = page.evaluate("() => document.getElementById('overlay').innerText.slice(0, 500)")
        print("--- review ---")
        print(review)

        browser.close()

    print("PHASES:", " ".join(phases))
    print("ERRORS:", len(errors))
    for error in errors[:20]:
        print("  ", error)
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "dist/index.html"))
