from pathlib import Path
import asyncio,json,glob
from PIL import Image
from playwright.async_api import async_playwright
r=Path(__file__).resolve().parents[1]
for e in json.loads((r/'data/art.json').read_text()):
 for ext in ['png','webp']:
  if ext not in e:continue
  with Image.open(r/e[ext]) as im:
   if 'png' in e: assert im.mode=='RGBA' and im.getchannel('A').getbbox()==(8,8,im.width-8,im.height-8)
async def main():
 async with async_playwright() as pw:
  executable=glob.glob('/opt/pw-browsers/chromium-*/chrome-linux64/chrome');b=await pw.chromium.launch(**({'executable_path':executable[0]} if executable else {}));p=await b.new_page(viewport={'width':320,'height':900});err=[];p.on('pageerror',lambda e:err.append(str(e)));await p.goto((r/'index.html').as_uri());assert await p.locator('#pads button').count()==4;assert await p.evaluate('document.documentElement.scrollWidth===320');
  await p.click('#demo');await p.wait_for_function("document.querySelector('#rig').dataset.pose==='hold'");await p.screenshot(path=str(r/'preview/01-hold.png'));await p.wait_for_function("document.querySelector('#cue').textContent==='准确收袖'");await p.wait_for_function("document.querySelector('#rig').dataset.pose==='finale'");
  await p.click('#early');await p.wait_for_function("document.querySelector('#rig').dataset.pose==='early'");await p.wait_for_function("document.querySelector('#stage').classList.contains('rescued')");
  await p.click('#miss');await p.wait_for_function("document.querySelector('#rig').dataset.pose==='recover'");await p.wait_for_function("document.querySelector('#stage').classList.contains('rescued')");
  await p.click('#start');await p.wait_for_timeout(300);await p.click('#pause');await p.wait_for_timeout(550);assert '暂停' in await p.locator('#cue').inner_text();await p.click('#pause');await p.wait_for_function("!document.querySelector('#stage').classList.contains('paused')");await p.wait_for_function("document.querySelector('#status').textContent.includes('结束')");assert await p.locator('#timeline button').count()>0;await p.click('[data-to=replay]');await p.click('#last');assert not await p.locator('#play').is_hidden();
  await p.click('[data-to=clues]');
  for i in range(3):
   await p.locator('#rooms button').nth(i).click();await p.click('#hotspot');assert '已发现' in await p.locator('#hotspot').inner_text();
  await p.screenshot(path=str(r/'preview/02-evidence.png'));await p.click('[data-to=routes]');await p.locator('#routeList button').nth(1).click();await p.click('#handoff');assert not await p.locator('#interlude').is_hidden();await p.click('#routeTry');assert await p.locator('#stage').get_attribute('data-route')=='side';await p.wait_for_selector('#mallet.swing');
  await p.click('[data-to=opening]');await p.click('#openError');await p.wait_for_selector('#openingStage[data-ready=error]');assert await p.locator('#enter').is_disabled();await p.click('#openRetry');await p.wait_for_selector('#openingStage[data-ready=ready]');await p.click('#openSkip');assert '已跳过' in await p.locator('#openStatus').inner_text();await p.screenshot(path=str(r/'preview/03-opening.png'));await p.click('#enter');assert not await p.locator('#play').is_hidden();assert not err,err;await b.close()
asyncio.run(main());print('PASS: alpha padding, 320px layout, correct/early/missed tail and recovery, elapsed pause/resume, last-run replay, three evidence hotspots, side mallet, opening error/retry/skip.')
