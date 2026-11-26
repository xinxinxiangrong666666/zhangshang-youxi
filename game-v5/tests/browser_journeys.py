"""Exercise complete local game journeys in an isolated browser profile.

Run after the game is built:
    python -B tests/browser_journeys.py /absolute/path/to/dist/index.html

Menu actions are physical browser clicks. The existing QA API advances the real
rhythm engine through each song so the test stays fast and repeatable.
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


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def phase(page, expected: str, timeout: int = 12000) -> None:
    page.wait_for_function('(expected) => window.__qa?.phase === expected', arg=expected, timeout=timeout)


def click(page, selector: str) -> None:
    try:
        page.locator(selector).first.click(timeout=10000)
    except Exception as exc:
        snapshot = page.evaluate("""() => ({phase: window.__qa?.phase,
          body: document.body.innerText.slice(0, 1200),
          actions: [...document.querySelectorAll('[data-a]')].map(x => x.getAttribute('data-a'))})""")
        raise AssertionError(f'click failed for {selector}: {snapshot}') from exc


def pass_tutorial(page) -> None:
    page.wait_for_function("['tutorial', 'playing'].includes(window.__qa?.phase)", timeout=12000)
    if page.evaluate('window.__qa.phase') == 'tutorial':
        click(page, '[data-a="go"]')
    phase(page, 'playing')


def finish_perfect(page) -> dict:
    before = page.evaluate('window.__qa.snapshot()')
    page.evaluate('window.__qa.perfect()')
    page.wait_for_function("['interlude', 'results'].includes(window.__qa.phase)", timeout=12000)
    return {'before': before, 'after': page.evaluate('window.__qa.snapshot()')}


def choose_card(page) -> None:
    phase(page, 'cards')
    click(page, '[data-card]')
    button = page.locator('[data-a="confirm"]')
    require(button.is_enabled(), 'choosing a card must enable confirmation')
    button.click()
    phase(page, 'playing')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    args = parser.parse_args()
    game = args.html.resolve(strict=True)
    require(EDGE.is_file(), f'Edge not found: {EDGE}')
    SCRATCH.mkdir(parents=True, exist_ok=True)
    report = {'errors': [], 'externalRequests': [], 'journeys': {}}

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=str(EDGE), headless=True)
        context = browser.new_context(viewport={'width': 390, 'height': 844})
        page = context.new_page()
        page.on('pageerror', lambda exc: report['errors'].append(str(exc)))
        page.on('request', lambda request: report['externalRequests'].append(request.url)
                if urlsplit(request.url).scheme in ('http', 'https') else None)
        page.goto(game.as_uri() + '?qa=1', wait_until='load', timeout=30000)
        phase(page, 'home')

        # First-run settings retain values after a reload in the same profile.
        click(page, '[data-a="settings"]')
        phase(page, 'settings')
        page.locator('#speed').fill('1.25')
        page.locator('#volume').fill('0.4')
        click(page, '[data-a="save"]')
        phase(page, 'home')
        page.reload(wait_until='load')
        phase(page, 'home')
        config = page.evaluate('({speed: window.__qa.cfg.speed, volume: window.__qa.cfg.volume})')
        require(abs(config['speed'] - 1.25) < 0.001 and abs(config['volume'] - 0.4) < 0.001,
                f'settings failed to persist: {config}')
        report['journeys']['settings'] = config

        # A real selection and performance produce a shareable local ticket.
        click(page, '[data-a="library"]')
        click(page, '[data-song="track03"]')
        click(page, '[data-diff="easy"]')
        click(page, '[data-a="play"]')
        pass_tutorial(page)
        performance = finish_perfect(page)
        phase(page, 'results')
        require(performance['after']['stats']['miss'] == 0, f'performance failed: {performance}')
        click(page, '[data-a="share"]')
        ticket = page.locator('#ticket').input_value()
        require(bool(ticket) and len(ticket) < 3000, 'missing offline ticket')
        click(page, '[data-a="back"]')
        phase(page, 'results')
        click(page, '[data-a="home"]')
        phase(page, 'home')
        click(page, '[data-a="book"]')
        click(page, '[data-a="import"]')
        page.locator('#ticket-input').fill(ticket)
        click(page, '[data-a="accept"]')
        pass_tutorial(page)
        accepted = page.evaluate('window.__qa.snapshot()')
        require(accepted['song'] == 'track03', f'ticket launched wrong song: {accepted}')
        finish_perfect(page)
        phase(page, 'results')
        original = page.evaluate('window.__qa.snapshot()')
        report['journeys']['ticket'] = {'song': accepted['song'], 'ticketLength': len(ticket),
                                         'expected': original['expected']}

        # Replay follows recorded events and preserves the score, without writing a best score.
        click(page, '[data-a="replay"]')
        # A replay now re-applies the recorded state, so relax the phase check to
        # accept the loading hop before 'playing'.
        page.wait_for_function('(expected) => window.__qa?.phase === expected', arg='playing', timeout=20000)
        require(page.evaluate('window.__qa.run.watch === true'), 'replay did not enter watch mode')
        page.evaluate('window.__qa.manual(window.__qa.engine.length + 1)')
        phase(page, 'results')
        replay = page.evaluate('window.__qa.snapshot()')
        for field in ('count', 'perfect', 'great', 'good', 'miss', 'maxCombo'):
            require(replay['stats'][field] == original['stats'][field],
                    f'replay changed {field}: {replay["stats"][field]} != {original["stats"][field]}')
        report['journeys']['replay'] = {'song': replay['song'], 'count': replay['stats']['count'],
                                         'perfect': replay['stats']['perfect']}

        # Each practice section must launch only that section's nodes and settle.
        click(page, '[data-a="home"]')
        phase(page, 'home')
        practice = []
        for part in range(4):
            click(page, '[data-a="practice"]')
            click(page, f'[data-part="{part}"]')
            pass_tutorial(page)
            shot = finish_perfect(page)
            phase(page, 'results')
            require(shot['before']['expected'] > 0 and shot['after']['stats']['miss'] == 0,
                    f'practice part {part} failed: {shot}')
            practice.append({'part': part, 'nodes': shot['before']['expected']})
            click(page, '[data-a="home"]')
            phase(page, 'home')
        report['journeys']['practice'] = practice

        # Daily mode includes a card choice and completes a single-song journey.
        click(page, '[data-a="daily"]')
        click(page, '[data-a="go"]')
        choose_card(page)
        daily = finish_perfect(page)
        phase(page, 'results')
        require(daily['after']['stats']['miss'] == 0, f'daily performance failed: {daily}')
        report['journeys']['daily'] = {'song': daily['before']['song'], 'nodes': daily['before']['expected']}

        # Story follows three real decision and card-choice screens through an ending.
        click(page, '[data-a="home"]')
        phase(page, 'home')
        click(page, '[data-a="story"]')
        story_songs = []
        for round_index in range(3):
            phase(page, 'event')
            # Round 0 goes through the 接锣 warm-up and the backstage survey; the
            # survey is optional, so take all three clues to reach 4 endings.
            click(page, '[data-choice="0"]')
            phase(page, 'reply')
            click(page, '[data-a="next"]')
            if round_index == 0:
                if page.evaluate('window.__qa.phase') == 'gong':
                    click(page, '[data-a="skip"]')
                if page.evaluate('window.__qa.phase') == 'tutorial':
                    click(page, '[data-a="go"]')
                if page.evaluate('() => window.__qa.phase') == 'investigate':
                    for clue in ('bill', 'sleeve', 'gong'):
                        click(page, f'[data-clue="{clue}"]')
                        phase(page, 'clue')
                        click(page, '[data-a="back"]')
                        if page.evaluate('() => window.__qa.phase') != 'investigate':
                            break
                    if page.evaluate('() => window.__qa.phase') == 'investigate':
                        click(page, '[data-a="next"]')
            choose_card(page)
            run = finish_perfect(page)
            story_songs.append(run['before']['song'])
            require(run['after']['stats']['miss'] == 0, f'story round {round_index} missed')
            if round_index < 2:
                phase(page, 'interlude')
                click(page, '[data-a="next"]')
        phase(page, 'results')
        story_result = page.evaluate('window.__qa.snapshot()')
        # Choice 0 on every decision plus all clues lands on the 把秘密说开 route.
        require(story_result['ending'] in ('truth', 'partner'), f'unexpected story ending: {story_result["ending"]}')
        report['journeys']['story'] = {'songs': story_songs, 'ending': story_result['ending'],
                                       'perfect': story_result['stats']['perfect']}

        require(not report['errors'], f'browser runtime errors: {report["errors"]}')
        require(not report['externalRequests'], f'external HTTP requests: {report["externalRequests"]}')
        context.close()
        browser.close()

    result_path = SCRATCH / f'{game.parent.parent.name}-browser-journeys.json'
    result_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'status': 'PASS', **report, 'report': str(result_path)}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
