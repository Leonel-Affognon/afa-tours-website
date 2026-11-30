import json,os,time
from playwright.sync_api import sync_playwright
os.makedirs('out',exist_ok=True)
URL='https://leonel-affognon.github.io/afa-tours-website/index.html?v=%d'%time.time()
with sync_playwright() as p:
  b=p.chromium.launch()
  for name,vp,dpr,throttle in [('iphone-4g',(390,844),3,True),('pc',(1440,900),2,False)]:
    c=b.new_context(viewport={'width':vp[0],'height':vp[1]},device_scale_factor=dpr,locale='en-US',is_mobile=name.startswith('iphone'))
    pg=c.new_page(); cdp=c.new_cdp_session(pg)
    if throttle: cdp.send('Network.enable'); cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':150,'downloadThroughput':9*1024*1024/8,'uploadThroughput':2*1024*1024/8})
    t0=time.time(); log=[]
    def onfin(r):
      try: n=len(r.response().body()) if r.response() else 0
      except Exception: n=-1
      log.append([round(time.time()-t0,2),r.resource_type,n,r.response().status if r.response() else 0,r.url[:160]])
    pg.on('requestfinished',onfin)
    pg.on('requestfailed',lambda r: log.append([round(time.time()-t0,2),r.resource_type,0,'FAIL '+str(r.failure),r.url[:160]]))
    pg.goto(URL,wait_until='domcontentloaded'); dcl=round(time.time()-t0,2)
    for s in (1,2,3,5,8):
      pg.wait_for_timeout(1000 if s==1 else (s-[1,2,3,5,8][[1,2,3,5,8].index(s)-1])*1000)
      pg.screenshot(path=f'out/{name}-{s}s.png')
    pg.evaluate("(()=>{const b=[...document.querySelectorAll('button,a')].find(x=>/^(Library|Bibliothèque)$/.test(x.textContent.trim()));b&&b.click()})()")
    for s in (2,5): pg.wait_for_timeout(2000 if s==2 else 3000); pg.screenshot(path=f'out/{name}-library-{s}s.png')
    json.dump({'dcl':dcl,'log':log},open(f'out/{name}.json','w'),indent=0)
    c.close()
  b.close()
