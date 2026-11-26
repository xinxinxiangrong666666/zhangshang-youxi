"""Smoke-test the built game in an isolated Edge browser.

Run with the user's Hermes Python environment:
    python tests/browser_smoke.py /absolute/path/to/dist/index.html

Artifacts are written to the Hermes scratch directory. No account or network
connection is needed. The game must be built before running this test.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

EDGE = Path(r'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
SCRATCH = Path(os.environ.get('HERMES_HOME', str(Path.home()))) / 'cache' / 'scratch' / 'zhangshang-v5-browser'


def check(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def wait_phase(page, phase: str, timeout: int = 12000) -> None:
    page.wait_for_function('(phase) => window.__qa?.phase === phase', arg=phase, timeout=timeout)


def activate_game(page) -> None:
    page.locator('[data-a="library"]').click()
    page.wait_for_selector('[data-a="play"]')
    page.locator('[data-a="play"]').click()
    page.wait_for_function("['tutorial', 'playing'].includes(window.__qa?.phase)", timeout=12000)
    if page.evaluate("window.__qa.phase") == 'tutorial':
        page.locator('[data-a="go"]').click()
    wait_phase(page, 'playing')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    args = parser.parse_args()
    game_file = args.html.resolve(strict=True)
    check(EDGE.is_file(), f'Edge executable not found: {EDGE}')
    SCRATCH.mkdir(parents=True, exist_ok=True)
    game_url = game_file.as_uri() + '?qa=1'
    observed: dict[str, object] = {'url': game_url, 'screens': [], 'errors': [], 'network': []}

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=str(EDGE), headless=True)
        context = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1)
        page = context.new_page()
        page.on('pageerror', lambda exc: observed['errors'].append(str(exc)))
        page.on('request', lambda request: observed['network'].append(request.url)
                if urlsplit(request.url).scheme in ('http', 'https') else None)
        page.goto(game_url, wait_until='load', timeout=30000)
        wait_phase(page, 'home')

        for width, height in [(320, 568), (390, 844), (768, 1024), (1280, 720)]:
            page.set_viewport_size({'width': width, 'height': height})
            page.wait_for_timeout(150)
            bounds = page.evaluate("""() => ({
              viewport: innerWidth,
              document: document.documentElement.scrollWidth,
              home: document.querySelector('.home')?.getBoundingClientRect().toJSON(),
              button: document.querySelector('[data-a=library]')?.getBoundingClientRect().toJSON()
            })""")
            check(bounds['document'] <= width, f'{width}x{height} horizontal overflow: {bounds}')
            button = bounds['button']
            check(button and button['width'] > 0 and button['height'] >= 30,
                  f'{width}x{height} missing primary button: {bounds}')
            check(button['left'] >= 0 and button['right'] <= width and
                  button['top'] >= 0 and button['bottom'] <= height,
                  f'{width}x{height} primary button outside viewport: {bounds}')
            observed['screens'].append({'viewport': [width, height], 'documentWidth': bounds['document']})
            if width == 390:
                page.screenshot(path=str(SCRATCH / f'home-{width}x{height}.png'))
        page.set_viewport_size({'width': 390, 'height': 844})
        page.wait_for_timeout(150)
        activate_game(page)
        page.wait_for_function("window.__qa.audioState.sourceActive === true", timeout=10000)
        audio = page.evaluate('window.__qa.audioState')
        check(audio.get('state') == 'running' and not audio.get('silent'), f'audio failed: {audio}')
        default_id = page.evaluate('window.__qa.songs[0].id')
        check(audio.get('sourceKey') == default_id and audio.get('sourceDuration') > 90,
              f'wrong music source: {audio}')
        observed['audio'] = audio
        page.screenshot(path=str(SCRATCH / 'playing-390x844.png'))

        first = page.evaluate('window.__qa.engine.notes[0]')
        page.evaluate('(t) => window.__qa.manual(t)', first['t'])
        key = ['d', 'f', 'j', 'k'][first['lane']]
        page.keyboard.down(key)
        page.wait_for_timeout(50)
        hit = page.evaluate('window.__qa.snapshot()')
        check(hit['stats']['perfect'] >= 1 and hit['stats']['miss'] == 0,
              f'real keyboard press did not judge the first note: {hit}')
        page.keyboard.up(key)
        page.screenshot(path=str(SCRATCH / 'playing-390x844.png'))
        observed['firstKey'] = {'key': key, 'lane': first['lane'], 'time': first['t'],
                                'perfect': hit['stats']['perfect']}

        # A touch can start on one lane and be released outside the field. The
        # visual pressed state must return to zero from the original pointer id.
        touch_note = page.evaluate("window.__qa.engine.notes.find(note => note.head === null && note.kind === 'tap')")
        page.evaluate('(t) => window.__qa.manual(t)', touch_note['t'])
        field = page.locator('#field')
        box = field.bounding_box()
        x = box['x'] + box['width'] * (touch_note['lane'] + 0.5) / 4
        y = box['y'] + box['height'] * 0.55
        page.mouse.move(x, y)
        page.mouse.down()
        touch_down = page.evaluate('window.__qa.inputState')
        page.mouse.move(box['x'] + box['width'] + 100, box['y'] + box['height'] + 100)
        page.mouse.up()
        touch_up = page.evaluate('window.__qa.inputState')
        check(touch_down['lanes'] and not touch_up['lanes'] and not any(touch_up['pressed']),
              f'pointer release outside the field left a pressed lane: {touch_up}')
        observed['pointerRelease'] = {'down': touch_down, 'up': touch_up}

        page.locator('#pause').click()
        wait_phase(page, 'paused')
        check(not page.evaluate('window.__qa.audioState.sourceActive'), 'audio source still active while paused')
        page.locator('[data-a="resume"]').click()
        wait_phase(page, 'playing', timeout=12000)
        page.wait_for_function('window.__qa.audioState.sourceActive === true', timeout=10000)
        observed['pauseResume'] = 'PASS'

        # Switch songs through the visible menu so each BGM is started by a real
        # browser gesture. The QA clock is used only after audio has started to
        # capture comparable stage frames without waiting through each excerpt.
        audio_tracks = []
        all_song_ids = page.evaluate('window.__qa.songs.map(song => song.id)')
        for song_id in all_song_ids:
            page.locator('#pause').click()
            wait_phase(page, 'paused')
            page.locator('[data-a="quit"]').click()
            wait_phase(page, 'home')
            page.locator('[data-a="library"]').click()
            page.locator(f'[data-song="{song_id}"]').click()
            page.locator('[data-a="play"]').click()
            wait_phase(page, 'playing')
            page.wait_for_function('(song) => window.__qa.audioState.sourceKey === song',
                                   arg=song_id, timeout=12000)
            track_state = page.evaluate('window.__qa.audioState')
            check(track_state.get('state') == 'running' and not track_state.get('silent')
                  and track_state.get('sourceActive') and track_state.get('sourceDuration') > 40,
                  f'{song_id} did not start the matching music: {track_state}')
            audio_tracks.append({'song': song_id, 'duration': track_state['sourceDuration']})
            page.evaluate('window.__qa.manual(8)')
            page.wait_for_timeout(120)
            page.screenshot(path=str(SCRATCH / f'{game_file.parent.parent.name}-{song_id}-playing.png'))
        observed['audioTracks'] = audio_tracks

        chart_results = []
        for song in all_song_ids:
            for difficulty in ('easy', 'normal', 'hard', 'challenge'):
                result = page.evaluate("""async ({song, difficulty}) => {
                  await window.__qa.start(song, difficulty);
                  const before = window.__qa.snapshot();
                  window.__qa.perfect();
                  const after = window.__qa.snapshot();
                  return {song, difficulty, expected: before.expected,
                          phase: after.phase, perfect: after.stats.perfect,
                          miss: after.stats.miss, count: after.stats.count};
                }""", {'song': song, 'difficulty': difficulty})
                check(result['phase'] == 'results' and result['perfect'] == result['expected']
                      and result['count'] == result['expected'] and result['miss'] == 0,
                      f'perfect chart failed: {result}')
                chart_results.append(result)
        observed['perfectCharts'] = chart_results

        missing = page.evaluate("""async () => {
          await window.__qa.start('track03', 'normal');
          const before = window.__qa.snapshot();
          window.__qa.missAll();
          const after = window.__qa.snapshot();
          return {expected: before.expected, phase: after.phase,
                  missed: after.stats.miss, count: after.stats.count};
        }""")
        check(missing['phase'] == 'results' and missing['missed'] == missing['expected']
              and missing['count'] == missing['expected'], f'zero-input settlement failed: {missing}')
        observed['zeroInput'] = missing
        check(not observed['errors'], f'browser runtime errors: {observed["errors"]}')
        check(not observed['network'], f'external HTTP requests: {observed["network"]}')
        context.close()

        silent = browser.new_context(viewport={'width': 390, 'height': 844})
        silent.add_init_script("""Object.defineProperty(window, 'AudioContext', {value: undefined});
        Object.defineProperty(window, 'webkitAudioContext', {value: undefined});""")
        silent_page = silent.new_page()
        silent_page.goto(game_url, wait_until='load', timeout=30000)
        wait_phase(silent_page, 'home')
        activate_game(silent_page)
        silent_state = silent_page.evaluate('window.__qa.audioState')
        check(silent_state.get('silent') is True, f'no-AudioContext fallback failed: {silent_state}')
        silent_result = silent_page.evaluate("""() => {
          const expected = window.__qa.snapshot().expected;
          window.__qa.perfect();
          const after = window.__qa.snapshot();
          return {expected, phase: after.phase, perfect: after.stats.perfect, miss: after.stats.miss};
        }""")
        check(silent_result['phase'] == 'results' and silent_result['perfect'] == silent_result['expected']
              and silent_result['miss'] == 0, f'silent play settlement failed: {silent_result}')
        observed['silent'] = silent_result
        silent.close()
        browser.close()

    report_path = SCRATCH / 'browser-smoke.json'
    report_path.write_text(json.dumps(observed, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'status': 'PASS', 'screens': observed['screens'], 'audio': observed['audio'],
                      'keyboard': observed['firstKey'], 'pauseResume': observed['pauseResume'],
                      'perfectCharts': len(observed['perfectCharts']), 'zeroInput': observed['zeroInput'],
                      'silent': observed['silent'], 'errors': len(observed['errors']),
                      'externalRequests': len(observed['network']), 'report': str(report_path)},
                     ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
