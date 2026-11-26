import asyncio,json,os,time,traceback
from pathlib import Path
from playwright.async_api import async_playwright
R=Path(__file__).resolve().parents[1];OUT=R/'tests';SH=OUT/'screenshots';SH.mkdir(exist_ok=True);URL=(R/'dist/index.html').as_uri()+'?qa=1';results=[];errors=[]
def log(n,d=True):results.append({'name':n,'result':d});print(n,str(d)[:160],flush=True)
async def phase(p,s):await p.wait_for_function('s=>__qa.phase===s',arg=s,timeout=12000)
async def shot(p,n):await p.screenshot(path=str(SH/(n+'.png')))
async def start(p,d='normal',i=0,ch=False):await p.evaluate('async a=>await __qa.start(...a)',[d,i,ch]);await phase(p,'playing')
async def story(p,route,clues=True,memory=False):
 await p.evaluate('__qa.home()');await p.click('[data-a=story]');await phase(p,'decision');await p.click('[data-choice=take]');await phase(p,'reply')
 if route=='truth':await shot(p,'02-expression')
 await p.click('[data-a=next]');await phase(p,'memory')
 if memory:
  await p.click('[data-a=demo]');await p.wait_for_timeout(1650)
  for k in [0,2,1]:await p.click(f'[data-pad="{k}"]')
  await phase(p,'memoryDone');await p.click('[data-a=next]')
 else:await p.click('[data-a=skip]')
 if await p.evaluate('__qa.phase')=='tutorial':await p.click('[data-a=go]')
 for i in range(3):
  await phase(p,'cards');await p.locator('[data-card]').first.click()
  if route=='truth' and i==0:await shot(p,'03-cards')
  await p.click('[data-a=confirm]');await phase(p,'playing');await p.evaluate('__qa.manual(0)');await p.evaluate('__qa.perfect(true)')
  if i==2:break
  await phase(p,'interlude');await p.click('[data-a=next]')
  if i==0:
   await phase(p,'investigate')
   if route=='truth':await shot(p,'04-investigate')
   if clues:
    for cid in ['sleeve','bill','gong']:
     await p.click(f'[data-clue={cid}]');await phase(p,'clue');await p.click('[data-a=back]');await phase(p,'investigate')
   await p.click('[data-a=next]');await phase(p,'decision');await p.click('[data-choice=ask]');await p.click('[data-a=next]')
  else:
   await phase(p,'decision')
   if not clues:assert await p.locator('[data-choice=truth]').is_disabled()
   await p.click(f'[data-choice={route}]');await p.click('[data-a=next]')
 await phase(p,'results');d=await p.evaluate('__qa.snapshot()');assert d['ending']==({'yield':'side'}.get(route,route));assert d['stats']['count']==d['expected'];log('story UI '+route,{'ending':d['ending'],'nodes':d['expected'],'build':d['stats']['build']});return d
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/opt/pw-browsers/chromium-1228/chrome-linux64/chrome' if Path('/opt/pw-browsers/chromium-1228/chrome-linux64/chrome').exists() else pw.chromium.executable_path),args=['--autoplay-policy=no-user-gesture-required'])
  ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,accept_downloads=True);p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));await p.goto(URL);await phase(p,'home');await shot(p,'01-home')
  for w,h in [(320,568),(375,667),(390,844),(430,932),(768,1024),(1280,720)]:
   await p.set_viewport_size({'width':w,'height':h});await p.wait_for_timeout(60);d=await p.evaluate('({sw:document.documentElement.scrollWidth,b:[...document.querySelectorAll(".home button")].map(x=>x.getBoundingClientRect().bottom)})');assert d['sw']<=w+1 and max(d['b'])<=h+1;log(f'layout {w}x{h}')
  await p.set_viewport_size({'width':390,'height':844})
  for music in ['a','r']:
   await p.evaluate('(m)=>__qa.config({music:m})',music)
   for diff in ['easy','normal','hard']:
    for i in range(3):
     for ch in [False,True]:
      await start(p,diff,i,ch);await p.evaluate('__qa.perfect(true)');d=await p.evaluate('__qa.snapshot()');assert d['phase']=='results' and d['stats']['miss']==0 and d['stats']['count']==d['expected'];assert await p.evaluate('__qa.technical(__qa.run.stats).score')==1000000
  log('36 full chart engine runs')
  for case in ['early','exact','never','cancel']:
   await start(p);await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.kind==='hold');__qa.manual(n.t);__qa.press(n.lane,7,n.t)}")
   if case=='early':await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.release(7,n.t+.1)}")
   if case=='exact':await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.manual(n.end);__qa.release(7,n.end)}")
   if case=='never':await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.step(n.end+.5)}")
   if case=='cancel':await p.dispatch_event('#laneCanvas','pointercancel',{'pointerId':7})
   tail=await p.evaluate("__qa.seg.notes.find(n=>n.kind==='hold').tail");assert tail==('perfect' if case=='exact' else 'miss');log('hold '+case,tail)
  await start(p);await p.evaluate('()=>{let n=__qa.seg.notes[0];__qa.manual(n.t)}');n=await p.evaluate('__qa.seg.notes[0]');box=await p.locator('#laneCanvas').bounding_box();x=box['x']+(n['lane']+.5)*box['width']/4;y=box['y']+box['height']*.88
  await p.touchscreen.tap(x,y);await p.touchscreen.tap(x,y);assert await p.evaluate('__qa.run.stats.count')==1;log('touch duplicate protection')
  await start(p,'hard',2);pair=await p.evaluate('()=>{let ns=__qa.seg.notes,n=ns.find(n=>ns.some(m=>m!==n&&m.t===n.t));return ns.filter(m=>m.t===n.t)}');await p.evaluate('(t)=>__qa.manual(t)',pair[0]['t']);await p.wait_for_timeout(40);before=await p.evaluate('__qa.run.stats.count')
  for i,n in enumerate(pair):await p.dispatch_event('#laneCanvas','pointerdown',{'pointerId':30+i,'clientX':box['x']+(n['lane']+.5)*box['width']/4,'clientY':y,'pointerType':'touch'})
  assert await p.evaluate('__qa.run.stats.count')==before+2;log('two finger chord')
  await start(p);await p.evaluate("()=>{let h=__qa.seg.notes.find(n=>n.kind==='hold');for(let n of __qa.seg.notes.filter(n=>n.t<h.t)){__qa.manual(n.t);__qa.press(n.lane,900+n.id,n.t);__qa.step(n.t);}__qa.manual(h.t);__qa.press(h.lane,77,h.t)}");await p.wait_for_timeout(320);await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.manual(n.t+.5);__qa.step(n.t+.5)}");await p.wait_for_timeout(100);await shot(p,'05-sleeve');assert await p.evaluate('__qa.pose')==2
  await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.manual(n.end);__qa.release(77,n.end)}");assert await p.evaluate('__qa.pose')==6;await shot(p,'06-release');log('animation states')
  await p.evaluate('__qa.run.stats.charge=100;__qa.focus()');assert await p.evaluate('__qa.run.stats.charge')==0;log('manual focus skill')
  d=await story(p,'truth',True,True);await shot(p,'07-ending');await p.click('[data-a=path]');await shot(p,'08-path');assert await p.locator('.log').count()==3;await p.click('[data-a=back]')
  async with p.expect_download() as dl:await p.click('[data-a=card]')
  await (await dl.value).save_as(str(SH/'scorecard.png'));log('scorecard PNG download')
  await p.click('[data-a=share]');code=await p.locator('textarea').input_value();await p.evaluate('(s)=>location.hash="tie="+s',code);await phase(p,'home');assert await p.locator('[data-a=accept]').count()==1;log('ticket roundtrip')
  await p.click('[data-a=book]');await p.click('[data-a=replay]');await phase(p,'playing')
  for i in range(3):
   await p.evaluate('__qa.manual(__qa.seg.duration+.2);__qa.step(__qa.seg.duration+.2)')
   if i<2:await phase(p,'playing')
  await phase(p,'results');rep=await p.evaluate('__qa.snapshot()');assert rep['stats']['sum']==d['stats']['sum'] and rep['stats']['build']==d['stats']['build'],(rep,d);log('replay exact score/build including focus')
  await p.evaluate('location.hash=""');await p.wait_for_timeout(100)
  for route in ['partner','solo','yield']:await story(p,route,False)
  await p.evaluate('__qa.home()');await p.click('[data-a=stage]');await phase(p,'playing');await p.wait_for_timeout(350);await p.click('#pause');await phase(p,'paused');a=await p.evaluate('__qa.audio.time');await p.wait_for_timeout(250);bb=await p.evaluate('__qa.audio.time');assert abs(bb-a)<.02;await p.click('[data-a=resume]');await phase(p,'playing');log('audio clock pause/resume')
  await p.evaluate('__qa.home()');await p.click('[data-a=settings]');await p.select_option('#diff','hard');await p.select_option('#music','r');await p.check('#low');await p.click('[data-a=save]');await p.reload();await phase(p,'home');assert await p.evaluate('__qa.cfg.diff')=='hard';log('settings persistence')
  await p.evaluate("localStorage.setItem('zsyx4.replay','{}');localStorage.setItem('zsyx4.endings','{}')");await p.click('[data-a=book]');await p.click('[data-a=replay]');assert await p.locator('#toast').inner_text()=='没有兼容的完整回放';log('corrupt storage recovery')
  c2=await b.new_context();await c2.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}})");p2=await c2.new_page();await p2.goto(URL);await phase(p2,'home');log('storage denied startup');await c2.close()
  p3=await ctx.new_page();await p3.goto((R/'dist/index.html').as_uri());await p3.wait_for_timeout(400);assert await p3.evaluate('typeof __qa')=='undefined';log('QA hooks absent in normal entry')
  assert not errors,errors;log('runtime errors',errors);await b.close()
 (OUT/'browser-results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
if __name__=='__main__':
 try:asyncio.run(main())
 except:print(traceback.format_exc(),flush=True);raise
