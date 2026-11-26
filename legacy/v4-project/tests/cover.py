import asyncio,os
from pathlib import Path
from playwright.async_api import async_playwright
R=Path(__file__).resolve().parents[1]
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/opt/pw-browsers/chromium-1228/chrome-linux64/chrome' if Path('/opt/pw-browsers/chromium-1228/chrome-linux64/chrome').exists() else pw.chromium.executable_path))
  p=await b.new_page(viewport={'width':1600,'height':900},device_scale_factor=1)
  await p.goto((R/'dist/index.html').as_uri());await p.wait_for_selector('[data-a=story]')
  await p.add_style_tag(content='''#app{max-width:none;width:1600px;height:900px;background:#1a100b}#stage{width:900px!important;height:900px!important}.home{padding:80px 70px 65px 930px;background:linear-gradient(90deg,transparent 30%,#1a100b55 48%,#1a100b 58%)}.home h1{font-size:64px;letter-spacing:8px}.home .sub{font-size:25px}.home .eyebrow{font-size:13px}.home .bottom h3{font-size:29px}.home .introline{font-size:18px;line-height:1.8}.home .btn{font-size:17px}.home .foot{font-size:10px}''')
  await p.wait_for_timeout(400);await p.screenshot(path=str(R/'docs/cover-16x9.png'));await b.close()
asyncio.run(main())
