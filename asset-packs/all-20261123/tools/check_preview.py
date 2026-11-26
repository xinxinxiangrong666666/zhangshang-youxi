import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
R=Path(__file__).resolve().parents[1]
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/opt/pw-browsers/chromium-1228/chrome-linux64/chrome' if Path('/opt/pw-browsers/chromium-1228/chrome-linux64/chrome').exists() else pw.chromium.executable_path))
  p=await b.new_page(viewport={'width':1280,'height':900});errors=[];p.on('pageerror',lambda e:errors.append(str(e)));await p.goto((R/'index.html').as_uri());await p.wait_for_function('document.querySelector("#actor").complete&&document.querySelector("#actor").naturalWidth>0');assert await p.locator('#poses button').count()==14 and await p.locator('#symbols .symbolcard').count()==20 and await p.locator('#fxButtons button').count()==12 and await p.locator('#music option').count()==6
  for theme in ['jade','cinnabar','indigo']:
   await p.select_option('#category','all');await p.select_option('#theme',theme);await p.wait_for_function('document.querySelector("#actor").complete&&document.querySelector("#actor").naturalWidth>0');assert await p.locator('#gallery .asset').count()==31
   await p.select_option('#category','pose');assert await p.locator('#gallery .asset').count()==14
   await p.locator('#faces button').first.click();assert 'expressions' in await p.locator('#actor').get_attribute('src')
   await p.locator('#poses button').nth(10).click();assert '10_open_new' in await p.locator('#actor').get_attribute('src')
  await p.select_option('#theme','jade');await p.select_option('#category','all');await p.get_by_text('成势印章',exact=True).click();assert await p.locator('.zfx-node').count()>=1;await p.wait_for_timeout(1300);assert await p.locator('.zfx-node').count()==0
  await p.evaluate('()=>{const s=document.getElementById("stage");for(let i=0;i<50;i++)ZSYXAssetsFX.play(s,"tap");}');assert await p.locator('.zfx-node').count()<=16;await p.wait_for_timeout(900);assert await p.locator('.zfx-node').count()==0
  await p.check('#reduce');assert 'zfx-reduced' in await p.locator('#stage').get_attribute('class');await p.click('#sequence');await p.wait_for_timeout(150);await p.click('#stopSequence');await p.wait_for_timeout(900);assert '已停止' in await p.locator('#status').inner_text()
  for i in range(6):
   await p.locator('#music').select_option(index=i);await p.evaluate('document.getElementById("musicPlayer").load()');await p.wait_for_function('document.getElementById("musicPlayer").readyState>=1');assert await p.evaluate('document.getElementById("musicPlayer").duration')>15
  await p.locator('#sounds button').first.click();await p.wait_for_function('document.getElementById("sfxPlayer").readyState>=1');assert await p.evaluate('document.getElementById("sfxPlayer").duration')>0
  await p.set_viewport_size({'width':320,'height':740});assert await p.evaluate('document.documentElement.scrollWidth')<=320
  await p.set_viewport_size({'width':1280,'height':900});await p.screenshot(path=str(R/'tools/preview-check.png'));assert not errors,errors
  (R/'PREVIEW_QA.json').write_text(json.dumps({'browser':'Chromium/Playwright Linux','themeSwitches':3,'poses':14,'symbols':20,'fx':12,'musicMetadataLoads':6,'boundedEffectCleanup':True,'smallViewportNoHorizontalOverflow':True,'runtimeErrors':errors,'note':'Preview functionality only, not original game integration or real mobile acceptance.'},ensure_ascii=False,indent=2));await b.close();print('Preview checks passed')
asyncio.run(main())
