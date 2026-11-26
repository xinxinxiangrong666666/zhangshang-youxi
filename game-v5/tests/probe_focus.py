"""Regression probe for the 定场 (stage) card and the stage-brightness slider.

Run: python -B tests/probe_focus.py dist/index.html

Guards the bug where an instance field named `focus` shadowed
RhythmEngine.focus(), so the 定场 button threw and the auto-release path killed
the requestAnimationFrame loop mid-act.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

EDGE = r"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
OUT = Path(__file__).resolve().parent.parent / ".tmp-cmp" / "focus-probe"


def main(path: str) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    url = Path(path).resolve().as_uri() + "?qa=1"
    errors: list[str] = []
    report: dict = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=EDGE, headless=True)
        page = browser.new_page(viewport={"width": 390, "height": 844})
        page.on("pageerror", lambda exc: errors.append(f"pageerror: {exc}"))
        page.on("console", lambda msg: errors.append(f"console.error: {msg.text}") if msg.type == "error" else None)
        page.goto(url)
        page.wait_for_function("() => window.__qa && window.__qa.phase === 'home'", timeout=30000)
        page.evaluate("() => localStorage.setItem('zsyx4.help', 'true')")

        # Start a normal run, then hand the engine the 定场 card. Pin the clock
        # 1 s before the first phrase (2.03–5.04 s): the phrase can settle inside
        # the 5 s window, so autoFocus has a legitimate gap to act on.
        page.evaluate("() => window.__qa.start('track03', 'normal')")
        page.wait_for_function("() => window.__qa.phase === 'playing'", timeout=30000)
        page.evaluate("() => window.__qa.manual(1.0)")
        page.evaluate("() => { window.__qa.run.owned.push('stage'); window.__qa.engine.owned.push('stage'); window.__qa.engine.charge = 100; }")

        page.wait_for_function("() => window.__qa.engine.focusActive === true", timeout=6000)
        report["autoOpened"] = page.evaluate(
            "() => ({ active: window.__qa.engine.focusActive, charge: window.__qa.engine.charge })")

        first = page.evaluate("() => window.__qa.metrics.draws")
        page.wait_for_timeout(400)
        second = page.evaluate("() => window.__qa.metrics.draws")
        report["loopAliveAfterAuto"] = {"drawsBefore": first, "drawsAfter": second}
        if second <= first:
            raise AssertionError("render loop stopped after auto 定场")

        # Window expiry must unlock the card; the button must fire it again.
        page.evaluate("() => { window.__qa.engine.expireFocus(1e6); window.__qa.engine.charge = 100; }")
        page.wait_for_timeout(150)
        page.evaluate("() => document.getElementById('focus').click()")
        page.wait_for_timeout(200)
        report["manualReopen"] = page.evaluate(
            "() => ({ active: window.__qa.engine.focusActive, label: document.getElementById('focus').textContent, charge: window.__qa.engine.charge })")
        if not report["manualReopen"]["active"]:
            raise AssertionError("定场 button did not reopen the window after expiry")

        third = page.evaluate("() => window.__qa.metrics.draws")
        page.wait_for_timeout(400)
        fourth = page.evaluate("() => window.__qa.metrics.draws")
        report["loopAliveAfterClick"] = {"drawsBefore": third, "drawsAfter": fourth}
        if fourth <= third:
            raise AssertionError("render loop stopped after clicking 定场")

        # Stage brightness must dim the performer too, not only the backdrop.
        sample = """
        () => {
          const canvas = document.getElementById('stagecanvas');
          const ctx = canvas.getContext('2d');
          const read = (x, y, w, h) => {
            const data = ctx.getImageData(x, y, w, h).data;
            let total = 0, count = 0;
            for (let i = 0; i < data.length; i += 16) {
              total += data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
              count += 1;
            }
            return total / Math.max(1, count);
          };
          return { whole: read(0, 0, canvas.width, canvas.height),
                   centre: read(Math.round(canvas.width * 0.3), Math.round(canvas.height * 0.35),
                                Math.round(canvas.width * 0.4), Math.round(canvas.height * 0.55)) };
        }
        """
        page.evaluate("() => window.__qa.config({ stageBright: 1 })")
        page.wait_for_timeout(300)
        bright = page.evaluate(sample)
        page.evaluate("() => window.__qa.config({ stageBright: 0.4 })")
        page.wait_for_timeout(300)
        dim = page.evaluate(sample)
        page.screenshot(path=str(OUT / "stage-bright-40.png"))
        page.evaluate("() => window.__qa.config({ stageBright: 1 })")
        page.wait_for_timeout(200)
        page.screenshot(path=str(OUT / "stage-bright-100.png"))
        report["brightness"] = {"at100": bright, "at40": dim}
        for region in ("whole", "centre"):
            if not dim[region] < bright[region] * 0.8:
                raise AssertionError(f"brightness did not dim {region}: {bright[region]} -> {dim[region]}")

        browser.close()

    report["errors"] = errors
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "dist/index.html"))
