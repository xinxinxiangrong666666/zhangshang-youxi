from pathlib import Path
import asyncio, glob, json, wave
from PIL import Image
from playwright.async_api import async_playwright
async def main():
 r=Path(__file__).resolve().parent; entries=json.loads((r/'manifest.json').read_text());assert len(entries)==18
 for e in entries:
  for fmt in ('png','webp'):
   im=Image.open(r/e[fmt]);assert im.size==(e['width'],e['height']);assert im.getchannel('A').getbbox()==(12,12,im.width-12,im.height-12)
 for p in (r/'frames').glob('*.json'):
  spec=json.loads(p.read_text());assert Image.open(p.with_suffix('.png')).size==(1280,512);assert Image.open(p.with_name(p.stem+'-preview.webp')).n_frames==10
 for p in (r/'audio').glob('*.wav'):
  with wave.open(str(p)) as w: assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(44100,2,1)
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=sorted(glob.glob('/opt/pw-browsers/chromium-*/chrome-linux64/chrome'))[0]);p=await b.new_page(viewport={'width':320,'height':740},has_touch=True);err=[];p.on('pageerror',lambda e: err.append(str(e)));await p.goto((r/'index.html').as_uri());await p.wait_for_function('!document.querySelector("#stage").classList.contains("intro")');assert await p.evaluate('document.documentElement.scrollWidth===320');assert await p.locator('#cards img').count()==12
  await p.click('#replay');assert await p.locator('#stage').evaluate('el=>el.classList.contains("intro")');await p.click('#skip');assert not await p.locator('#stage').evaluate('el=>el.classList.contains("intro")')
  await p.keyboard.down('d');await p.wait_for_timeout(290);assert 'sweep_high' in (await p.locator('#actor').get_attribute('src'));await p.keyboard.up('d');assert 'turn' in (await p.locator('#actor').get_attribute('src'));assert await p.locator('#judge').inner_text()=='收袖'
  await p.locator('#lanes button').nth(2).tap();assert await p.locator('#effects .fx').count()>0
  for i in range(8):await p.locator('#hits button').nth(i).click()
  await p.wait_for_timeout(1500);assert await p.locator('#effects .fx').count()==0
  await p.click('#motion');await p.wait_for_timeout(2300);assert 'finale' in (await p.locator('#actor').get_attribute('src')); assert not err,err
  await p.emulate_media(reduced_motion='reduce');await p.click('#replay');assert not await p.locator('#stage').evaluate('el=>el.classList.contains("intro")');await b.close()
 (r/'QA.txt').write_text('PASS: PNG/WebP alpha padding and dimensions; six 10-frame VFX resources; WAV headers; Chromium local-file 320px layout, intro autoplay/skip/replay, keyboard hold/release, tap, VFX cleanup, pose sequence, reduced-motion skip. Not a test of V4/V4.1 integration or phone hardware.\n')
 print('PASS all checks')
asyncio.run(main())
