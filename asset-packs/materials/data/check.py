import asyncio,glob,json,wave
from pathlib import Path
from PIL import Image
from playwright.async_api import async_playwright
r=Path(__file__).resolve().parents[1]
ph=json.loads((r/'data/phrases.json').read_text()); assert len(ph)==12
for p in ph:
 with wave.open(str(r/p['audio'])) as w:assert abs(w.getnframes()/w.getframerate()*1000-p['durationMs'])<.1
 for d,chart in p['events'].items():
  assert all(0<=n['lane']<4 and 0<n['atMs']<=n['endMs']<p['durationMs'] for n in chart)
  for n in chart: assert sum(m['atMs']<=n['atMs']<=m['endMs'] for m in chart)<=2
async def test():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=glob.glob('/opt/pw-browsers/chromium-*/chrome-linux64/chrome')[0]);p=await b.new_page(viewport={'width':390,'height':844},accept_downloads=True);err=[];p.on('pageerror',lambda e:err.append(str(e)));await p.goto((r/'index.html').as_uri());await p.locator('#hint').wait_for();assert await p.locator('#phrase option').count()==12;assert await p.locator('.tile img[src$="svg"]').count()==22
  for w in [320,390,760]:
   await p.set_viewport_size({'width':w,'height':844});assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  await p.set_viewport_size({'width':390,'height':844}); await p.click('#demo'); await p.wait_for_function("document.getElementById('result').textContent.includes('5/5')",timeout=9000);await p.screenshot(path=str(r/'release/01-rhythm-demo.png'))
  # Record a real elapsed-time run using trusted keyboard inputs near the scheduled marks.
  await p.click('#start');await p.wait_for_timeout(1370);await p.keyboard.press('d');await p.wait_for_timeout(345);await p.keyboard.press('f');await p.wait_for_timeout(360);await p.keyboard.down('j');await p.wait_for_timeout(1425);await p.keyboard.up('j');await p.wait_for_timeout(680);await p.keyboard.press('k');await p.wait_for_timeout(1850)
  await p.click('[data-tab=replay]');assert '节点' in await p.locator('#summary').inner_text();
  async with p.expect_download() as dl:await p.click('#ticket')
  assert (await dl.value).suggested_filename=='zsyx-ticket.json';ticket=await p.locator('#ticketText').input_value();await p.fill('#otherTicket',ticket);await p.click('#compare');assert '准确率' in await p.locator('#comparison').inner_text();await p.click('#last');await p.wait_for_function("document.getElementById('result').textContent.includes('回放')",timeout=9000)
  await p.click('[data-tab=clues]');
  for i in range(3):
   await p.locator('#placeButtons button').nth(i).click();await p.click('#hotspot');assert '已发现' in await p.locator('#hotspot').inner_text();await p.wait_for_function("document.querySelector('#roomArt').naturalWidth>0")
  await p.screenshot(path=str(r/'release/02-evidence.png'))
  await p.click('[data-tab=routes]');
  for i in range(4):
   await p.locator('#routeButtons button').nth(i).click();await p.wait_for_function("document.querySelector('#routeArt').naturalWidth>0")
  await p.click('#routeTry');assert await p.locator('#stage').get_attribute('data-side')=='true';await p.click('#stop');await p.click('[data-tab=routes]');await p.screenshot(path=str(r/'release/03-route.png'))
  await p.click('[data-tab=open]');await p.click('#openFail');await p.wait_for_selector('#opening[data-ready=error]');await p.click('#openRetry');await p.wait_for_selector('#opening[data-ready=ready]');await p.click('#openSkip');assert '已跳过' in await p.locator('#openStatus').inner_text();await p.click('#openReduced');await p.wait_for_selector('#opening[data-ready=ready]');assert not await p.locator('#opening').evaluate('e=>e.classList.contains("opening")'); await p.screenshot(path=str(r/'release/04-opening.png'))
  assert not err,err;await b.close()
asyncio.run(test());print('PASS: 12 WAV timelines, 36 charts, no >2 overlapping active notes; local Chromium 320/390/760px; normal demo 5/5; keyboard run, ticket/equality preview and replay; 3 evidence interactions; 4 art routes and side stage selection; splash failure/retry/skip/static.')
