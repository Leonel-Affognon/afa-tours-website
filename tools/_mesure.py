import json,os,time,re
from playwright.sync_api import sync_playwright
os.makedirs('out',exist_ok=True)
B='https://leonel-affognon.github.io/afa-tours-website/'
pages=['index.html','circuits.html','destinations.html','experiences.html','agenda.html','gallery.html','about.html','contact.html','composer-sejour.html','reserver-circuit.html','demande-sejour.html','circuits/index.html','circuits/axe-du-pouvoir.html','circuits/secrets-riviere-noire.html','circuits/route-memoires.html','circuits/egungun.html','circuits/traces-danxome.html','blog/galettes-du-benin.html']
res=[]
with sync_playwright() as p:
  b=p.chromium.launch()
  c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=3,locale='fr-FR',is_mobile=True,has_touch=True)
  for pgname in pages:
    pg=c.new_page(); t0=time.time()
    def fin(r,pgname=pgname):
      if r.resource_type!='image': return
      try: n=len(r.response().body())
      except Exception: n=-1
      res.append((pgname,round(time.time()-t0,1),n,r.url))
    pg.on('requestfinished',fin)
    pg.on('requestfailed',lambda r,pgname=pgname: r.resource_type=='image' and res.append((pgname,-1,-1,'FAIL '+r.url)))
    try:
      pg.goto(B+pgname+'?v=%d'%time.time(),wait_until='load',timeout=45000)
      if pgname=='index.html':
        for tab in ['Circuits','Bibliothèque','Réservations','Notre équipe','Tours','Library','Bookings','Our team']:
          pg.evaluate("t=>{const b=[...document.querySelectorAll('button,a')].find(x=>x.textContent.trim()===t);b&&b.click()}",tab); pg.wait_for_timeout(1500)
          for i in range(8): pg.mouse.wheel(0,900); pg.wait_for_timeout(300)
          pg.evaluate("window.scrollTo(0,0)")
        # ouvrir quelques fiches circuit
        for i in range(3):
          pg.evaluate("i=>{const b=[...document.querySelectorAll('button,a')].filter(x=>/Voir les détails|See details/.test(x.textContent))[i];b&&b.click()}",i); pg.wait_for_timeout(2000)
          pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
      else:
        for i in range(10): pg.mouse.wheel(0,900); pg.wait_for_timeout(300)
      pg.wait_for_timeout(2500)
    except Exception as e: print('ERR',pgname,str(e)[:100])
    pg.close()
  b.close()
seen={}
for pgname,t,n,u in res:
  k=u.split('?')[0]
  if k not in seen: seen[k]=(pgname,t,n,u)
def ok(u): return '/img/opt/' in u or '/img/icons/' in u or u.endswith('.svg')
print('TOTAL images uniques',len(seen))
print('--- NON ALLEGEES (triées par poids) ---')
for k,(pgname,t,n,u) in sorted(seen.items(),key=lambda x:-x[1][2]):
  if not ok(u): print(n//1024,'KB |',pgname,'|',u[:170])
print('--- ALLEGEES > 200 KB ---')
for k,(pgname,t,n,u) in sorted(seen.items(),key=lambda x:-x[1][2]):
  if ok(u) and n>200*1024: print(n//1024,'KB |',pgname,'|',u.split('/')[-1])
