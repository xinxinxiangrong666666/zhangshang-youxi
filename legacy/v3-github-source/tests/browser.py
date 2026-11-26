import asyncio,json,time,statistics,traceback,os
from pathlib import Path
from playwright.async_api import async_playwright
R=Path(__file__).resolve().parents[1];OUT=R/'tests';(OUT/'screenshots').mkdir(exist_ok=True);URL=(R/'dist/index.html').as_uri()+'?qa=1';records=[];errors=[]
def log(n,d=True):records.append({'name':n,'result':d});print(n,str(d)[:170],flush=True)
async def phase(p,s):await p.wait_for_function('s=>__qa.phase===s',arg=s,timeout=12000)
async def start(p,d='normal',i=0,enc=False):await p.evaluate('async a=>await __qa.start(...a)',['practice',d,i,enc]);await phase(p,'playing')
async def shot(p,n):await p.screenshot(path=str(OUT/'screenshots'/f'{n}.png'))
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/opt/pw-browsers/chromium-1228/chrome-linux64/chrome'),args=['--autoplay-policy=no-user-gesture-required'])
  ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,accept_downloads=True);p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));await p.goto(URL);await phase(p,'home');await shot(p,'01-home')
  for w,h in [(320,568),(375,667),(390,844),(430,932),(768,1024),(1280,720)]:
   await p.set_viewport_size({'width':w,'height':h});await p.wait_for_timeout(80);d=await p.evaluate('({sw:document.documentElement.scrollWidth,bs:[...document.querySelectorAll(".home button")].map(x=>{let r=x.getBoundingClientRect();return {x:r.x,b:r.bottom}})})');assert d['sw']<=w+1 and all(x['x']>=0 and x['b']<=h+1 for x in d['bs']),d;log(f'layout {w}x{h}')
  await p.set_viewport_size({'width':390,'height':844})
  for music in ['a','r']:
   await p.evaluate('(m)=>__qa.config({music:m})',music)
   for diff in ['easy','normal','hard']:
    for i in range(3):
     for enc in [False,True]:
      await start(p,diff,i,enc);await p.evaluate('__qa.perfect()');d=await p.evaluate('__qa.snapshot()');assert d['phase']=='results' and d['stats']['miss']==0 and d['stats']['count']==d['expected'],d;assert await p.evaluate('__qa.score(__qa.run.stats).score')==1000000
  log('36 full chart engine runs perfect',True)
  for case in ['early','exact','never','cancel']:
   await start(p);await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.kind==='hold');__qa.manual(n.t);__qa.press(n.lane,7,n.t)}")
   if case=='early':await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.release(7,n.t+.1)}")
   if case=='exact':await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.manual(n.end);__qa.release(7,n.end)}")
   if case=='never':await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.step(n.end+.5)}")
   if case=='cancel':await p.dispatch_event('#field','pointercancel',{'pointerId':7})
   d=await p.evaluate("__qa.seg.notes.find(n=>n.kind==='hold').tail");assert d==('perfect' if case=='exact' else 'miss'),(case,d);log('hold '+case,d)
  await start(p);await p.evaluate('()=>{let n=__qa.seg.notes[0];__qa.manual(n.t)}');n=await p.evaluate('__qa.seg.notes[0]');box=await p.locator('#field').bounding_box();await p.touchscreen.tap(box['x']+(n['lane']+.5)*box['width']/4,box['y']+box['height']*.88);await p.touchscreen.tap(box['x']+(n['lane']+.5)*box['width']/4,box['y']+box['height']*.88);assert await p.evaluate('__qa.run.stats.count')==1;log('real touch duplicate protection')
  await start(p,'hard',2);pair=await p.evaluate('()=>{let ns=__qa.seg.notes,n=ns.find(n=>ns.some(m=>m!==n&&m.t===n.t));return ns.filter(m=>m.t===n.t)}');await p.evaluate('(t)=>__qa.manual(t)',pair[0]['t'])
  await p.wait_for_timeout(60);before=await p.evaluate('__qa.run.stats.count')
  for i,n in enumerate(pair):await p.dispatch_event('#field','pointerdown',{'pointerId':30+i,'clientX':box['x']+(n['lane']+.5)*box['width']/4,'clientY':box['y']+box['height']*.9,'pointerType':'touch'})
  assert await p.evaluate('__qa.run.stats.count')==before+2;log('two finger chord')
  # Screenshots of actual response states, not conceptual artwork.
  await start(p);await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.kind==='hold');__qa.manual(n.t);__qa.press(n.lane,77,n.t)}");await p.wait_for_timeout(300);await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.manual(n.t+.55);__qa.step(n.t+.55)}");await p.wait_for_timeout(180);await shot(p,'02-sleeve');assert await p.evaluate('__qa.pose')==2
  await p.evaluate("()=>{let n=__qa.seg.notes.find(n=>n.holding);__qa.manual(n.end);__qa.release(77,n.end)}");assert await p.evaluate('__qa.pose')==6;await shot(p,'03-release');log('hold and release animation state')
  await start(p);await p.evaluate("()=>{let es=[];for(let n of __qa.seg.notes.filter(n=>n.p===0)){es.push({t:n.t,n,tail:false});if(n.kind==='hold')es.push({t:n.end,n,tail:true});}es.sort((a,b)=>a.t-b.t);for(let e of es){__qa.manual(e.t);if(e.tail)__qa.release(1000+e.n.id,e.t);else __qa.press(e.n.lane,1000+e.n.id,e.t);__qa.step(e.t);}}");assert await p.evaluate('__qa.pose')==3;await shot(p,'04-cheng');log('phrase finale pose and effects',await p.evaluate('__qa.fx'))
  await p.evaluate('__qa.home()');await p.click('[data-a=story]');await phase(p,'event');await shot(p,'05-story')
  for i in range(3):
   await p.click('[data-choice="0"]');await p.click('[data-a=next]')
   if await p.evaluate('__qa.phase')=='tutorial':await p.click('[data-a=go]')
   await phase(p,'cards');await p.locator('[data-card]').first.click();
   if i==0:await shot(p,'06-cards')
   await p.click('[data-a=confirm]');await phase(p,'playing');await p.evaluate('__qa.manual(0)');await p.evaluate('__qa.perfect()')
   if i<2:await phase(p,'interlude');await p.click('[data-a=next]');await phase(p,'event')
  await phase(p,'results');d=await p.evaluate('__qa.snapshot()');assert d['ending']=='full' and d['stats']['count']==d['expected'];await shot(p,'07-result');log('full story UI',d)
  async with p.expect_download() as dl:await p.click('[data-a=card]')
  await (await dl.value).save_as(str(OUT/'screenshots/scorecard.png'));log('scorecard PNG download')
  await p.click('[data-a=share]');code=await p.locator('textarea').input_value();assert len(code)>50;await p.evaluate('(s)=>location.hash="tie="+s',code);await phase(p,'home');assert await p.locator('[data-a=accept]').count()==1;log('ticket import')
  await p.click('[data-a=book]');await p.click('[data-a=replay]');await phase(p,'playing');await p.wait_for_timeout(100);await shot(p,'08-watch')
  for i in range(3):
   await p.evaluate('__qa.manual(__qa.seg.length+.2);__qa.step(__qa.seg.length+.2)')
   if i<2:await phase(p,'playing')
  await phase(p,'results');rep=await p.evaluate('__qa.snapshot()');assert rep['stats']['sum']==d['stats']['sum'] and rep['stats']['build']==d['stats']['build'],(rep,d);log('replay score and build exact')
  await p.evaluate('location.hash="";__qa.home()');await p.click('[data-a=stage]');await phase(p,'playing');await p.wait_for_timeout(400);await p.click('#pause');await phase(p,'paused');await p.click('[data-a=resume]');await phase(p,'playing');log('pause resume')
  await p.evaluate('__qa.home()');await p.click('[data-a=settings]');await p.select_option('#diff','hard');await p.select_option('#music','r');await p.check('#low');await p.click('[data-a=save]');await p.reload();await phase(p,'home');assert await p.evaluate('__qa.cfg.diff')=='hard';log('settings persist')
  await p.evaluate("localStorage.setItem('zsyx3.replay','{}');localStorage.setItem('zsyx3.endings','{}')");await p.click('[data-a=book]');await p.click('[data-a=replay]');assert await p.locator('.toast').count()>0;log('corrupt data recovery')
  c2=await b.new_context();await c2.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}})");p2=await c2.new_page();await p2.goto(URL);await phase(p2,'home');log('storage blocked startup');await c2.close()
  p3=await ctx.new_page();await p3.goto((R/'dist/index.html').as_uri());await p3.wait_for_timeout(500);assert await p3.evaluate('typeof __qa')=='undefined';log('production QA hooks absent')
  assert not errors,errors;log('runtime errors',errors);await b.close()
 (OUT/'browser-results.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
if __name__=='__main__':
 try:asyncio.run(main())
 except:print(traceback.format_exc(),flush=True);raise
