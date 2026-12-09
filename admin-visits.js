// Suivi des visites de l'agence : saisie, bilan par période, export
import {keep,toast} from "./admin-site.js";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const iso=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const money=n=>Math.round(n||0).toLocaleString("fr-FR").replace(/ /g," ")+" FCFA";
const MOIS=["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"];
function range(p,from,to,st={}){
 const n=new Date(),t=new Date(n.getFullYear(),n.getMonth(),n.getDate());
 const Y=st.y||n.getFullYear(),M=st.m??n.getMonth();
 if(p==="week"){const d=(t.getDay()+6)%7,s=new Date(t);s.setDate(t.getDate()-d);const e=new Date(s);e.setDate(s.getDate()+6);return [iso(s),iso(e),"Cette semaine"]}
 if(p==="month")return [iso(new Date(Y,M,1)),iso(new Date(Y,M+1,0)),MOIS[M].charAt(0).toUpperCase()+MOIS[M].slice(1)+" "+Y];
 if(p==="year")return [Y+"-01-01",Y+"-12-31","Année "+Y];
 if(p==="all")return ["0000-01-01","9999-12-31","Depuis le début"];
 return [from||"0000-01-01",to||"9999-12-31","Période choisie"];
}
export const renderVisits=(content,supabase,st={})=>keep(content,()=>visits(content,supabase,st));
async function visits(content,supabase,st){
 st.p=st.p||"month";
 const nowD=new Date();st.y=st.y||nowD.getFullYear();st.m=st.m??nowD.getMonth();
 content.innerHTML="<h2>Visites</h2><p>Chargement…</p>";
 const {data:all,error}=await supabase.from("visits").select("*").order("visit_date",{ascending:false}).limit(2000);
 if(error){content.innerHTML="<h2>Visites</h2><p>"+esc(error.message)+"</p>";return}
 const [a,b,label]=range(st.p,st.from,st.to,st);
 const anneesDispo=[...new Set([...all.map(r=>+String(r.visit_date).slice(0,4)),nowD.getFullYear()])].filter(Boolean).sort((x,y)=>x-y);
 const pickers=st.p==="month"?'<div class="vs-pk"><button type="button" class="sx-btn" id="vs-mprev" aria-label="Mois précédent">‹</button><select id="vs-my" aria-label="Année">'+anneesDispo.map(y=>'<option value="'+y+'"'+(y===st.y?" selected":"")+">"+y+"</option>").join("")+'</select><div class="vs-mgrid">'+MOIS.map((m,i)=>'<button type="button" data-mm="'+i+'" class="'+(i===st.m?"on":"")+'">'+m.charAt(0).toUpperCase()+m.slice(1,4)+"</button>").join("")+'</div><button type="button" class="sx-btn" id="vs-mnext" aria-label="Mois suivant">›</button></div>'
 :st.p==="year"?'<div class="vs-pk vs-ygrid">'+anneesDispo.map(y=>'<button type="button" data-yy="'+y+'" class="'+(y===st.y?"on":"")+'">'+y+"</button>").join("")+"</div>":"";
 const rows=all.filter(r=>r.visit_date>=a&&r.visit_date<=b);
 const sum=(f)=>rows.reduce((s,r)=>s+Number(f(r)||0),0);
 const inc=sum(r=>r.income_xof),exp=sum(r=>r.expenses_xof),pax=sum(r=>r.pax);
 const group=(fn)=>{const m={};rows.forEach(r=>{const k=fn(r)||"Non précisé";m[k]=m[k]||{n:0,pax:0,inc:0};m[k].n++;m[k].pax+=r.pax||0;m[k].inc+=Number(r.income_xof||0)-Number(r.expenses_xof||0)});return Object.entries(m).sort((x,y)=>y[1].n-x[1].n)};
 const tbl=(title,g)=>g.length?'<div class="vs-box"><h4>'+title+'</h4>'+g.slice(0,10).map(([k,v])=>'<div class="vs-r"><span>'+esc(k)+'</span><b>'+v.n+' visite'+(v.n>1?"s":"")+' · '+v.pax+' pers.</b></div>').join("")+"</div>":"";
 const P=[["week","Semaine"],["month","Mois"],["year","Année"],["all","Tout"],["custom","Période du…"]];
 const dow=d=>new Date(d+"T00:00:00").toLocaleDateString("fr-FR",{weekday:"short",day:"2-digit",month:"short",year:"numeric"});
 content.innerHTML='<div class="ad-head"><div><h2>Visites de l’agence</h2><p class="ad-intro">Notez chaque visite faite avec des clients. Choisissez ensuite une période pour faire le point : semaine, mois, année ou dates libres.</p></div><button class="sx-btn pri big" type="button" id="vs-new">+ Noter une visite</button></div>'+
 '<div class="vs-per">'+P.map(x=>'<button type="button" data-p="'+x[0]+'" class="'+(st.p===x[0]?"on":"")+'">'+x[1]+"</button>").join("")+'</div>'+
 pickers+
 (st.p==="custom"?'<div class="vs-cu"><label>Du<input type="date" id="vs-f" value="'+esc(st.from||"")+'"></label><label>Au<input type="date" id="vs-t" value="'+esc(st.to||"")+'"></label><button class="sx-btn pri" type="button" id="vs-go">Afficher</button></div>':"")+
 '<p class="vs-lab"><b>'+label+"</b>"+(st.p!=="all"?" · du "+dow(a)+" au "+dow(b):"")+'</p>'+
 '<div class="booking-stats vs-stats"><div><span>Visites</span><strong>'+rows.length+'</strong></div><div><span>Personnes accueillies</span><strong>'+pax+'</strong></div><div><span>Recettes</span><strong class="vs-m">'+money(inc)+'</strong></div><div><span>Résultat (recettes − dépenses)</span><strong class="vs-m">'+money(inc-exp)+'</strong></div></div>'+
 '<section class="sx-form" id="vs-wrap" hidden><div class="ad-fh"><h3 class="sx-h" id="vs-title">Noter une visite</h3><button type="button" class="sx-btn" id="vs-close">Fermer</button></div><form id="vs-f2"><input type="hidden" name="id"><div class="ad-grid"><label>Date<input name="visit_date" type="date" required></label><label>Circuit ou lieu visité<input name="tour" required list="vs-tours" placeholder="Ex. Ganvié"></label><datalist id="vs-tours">'+[...new Set(all.map(r=>r.tour).filter(Boolean))].map(t=>'<option value="'+esc(t)+'">').join("")+'</datalist><label>Client ou groupe<input name="client" placeholder="Ex. Famille Martin"></label><label>Nombre de personnes<input name="pax" type="number" min="1" value="1"></label><label>Guide<input name="guide" list="vs-guides" placeholder="Qui a accompagné ?"></label><datalist id="vs-guides">'+[...new Set(all.map(r=>r.guide).filter(Boolean))].map(t=>'<option value="'+esc(t)+'">').join("")+'</datalist><label>Comment le client nous a connus<input name="source" placeholder="Facebook, bouche à oreille…"></label><label>Recette encaissée (FCFA)<input name="income_xof" type="number" min="0" step="500" value="0"></label><label>Dépenses (FCFA)<input name="expenses_xof" type="number" min="0" step="500" value="0"></label><label>Origine de la visite<select name="origin"><option value="terrain">Visite terrain (saisie manuelle)</option><option value="site">Via le site (réservation)</option></select></label><label>Code de réservation liée (facultatif)<input name="booking_ref" placeholder="Ex. AFA-1A2B3C4D ou nom"></label><label>Document lié, devis ou facture (facultatif)<input name="doc_ref" placeholder="Ex. FAC-2026-0012"></label><p class="sx-msg wide" id="vs-doc-info" aria-live="polite"></p><div class="wide vs-nat"><b>Nationalités du groupe</b><small>Plusieurs nationalités possibles. « Non précisée » compte dans le total.</small><div id="vs-nat-rows"></div><button type="button" class="sx-btn" id="vs-nat-add">+ Ajouter une nationalité</button><p class="sx-msg" id="vs-nat-total" aria-live="polite"></p></div><label class="wide">Remarques<textarea name="notes" rows="3"></textarea></label></div><p class="sx-msg" id="vs-msg" aria-live="polite"></p><div class="sx-bar"><button class="sx-btn pri big" type="submit">Enregistrer la visite</button></div></form></section>'+
 '<div class="vs-grid">'+tbl("Par circuit ou lieu",group(r=>r.tour))+tbl("Par guide",group(r=>r.guide))+tbl("Par provenance",group(r=>r.source))+"</div>"+
 '<div class="ad-head" style="margin-top:22px"><h3 class="sx-h">Visites de la période ('+rows.length+')</h3><button class="sx-btn" type="button" id="vs-csv"'+(rows.length?"":" disabled")+'>Télécharger (Excel/CSV)</button><button class="sx-btn pri" type="button" id="vs-pdf"'+(rows.length?"":" disabled")+'>Télécharger en PDF</button></div>'+
 '<div class="ad-list vs-list">'+(rows.length?rows.map(r=>'<article class="ad-item"><div class="ad-it"><b>'+esc(r.tour||"Visite")+'</b><small>'+dow(r.visit_date)+" · "+r.pax+" pers."+(r.guide?" · guide "+esc(r.guide):"")+(r.client?" · "+esc(r.client):"")+" · "+(r.origin==="site"?"Via le site":"Visite terrain")+(r.booking_id?" · réservation liée":"")+(r.document_id?" · document lié":"")+'</small><small>Recette '+money(r.income_xof)+" · dépenses "+money(r.expenses_xof)+"</small>"+(r.notes?'<small>'+esc(r.notes)+"</small>":"")+'</div><div class="sx-act"><button class="sx-btn" data-e="'+r.id+'" type="button">Modifier</button><button class="sx-btn dg" data-d="'+r.id+'" type="button">Supprimer</button></div></article>').join(""):'<div class="ad-empty"><b>Aucune visite sur cette période.</b><p>Cliquez sur « + Noter une visite » après chaque sortie avec des clients.</p></div>')+"</div>";
 const form=content.querySelector("#vs-f2"),wrap=content.querySelector("#vs-wrap"),msg=content.querySelector("#vs-msg");
 const open=t=>{wrap.hidden=false;content.querySelector("#vs-title").textContent=t;wrap.scrollIntoView({behavior:"smooth",block:"start"})};
 const natRows=content.querySelector("#vs-nat-rows"),natTotal=content.querySelector("#vs-nat-total");
 const natLine=(nat="",n="")=>{const d=document.createElement("div");d.className="vs-natl";d.innerHTML='<input name="nat_name" list="vs-nat-list" placeholder="Nationalité" value="'+esc(nat)+'"><input name="nat_n" type="number" min="1" placeholder="Personnes" value="'+esc(n)+'"><button type="button" class="sx-btn dg" aria-label="Retirer">×</button>';d.querySelector("button").onclick=()=>{d.remove();natCheck()};d.querySelectorAll("input").forEach(i=>i.oninput=natCheck);natRows.appendChild(d)};
 const natReadRows=()=>[...natRows.querySelectorAll(".vs-natl")].map(d=>({nationality:d.querySelector('[name=nat_name]').value.trim(),persons:Math.max(0,+d.querySelector('[name=nat_n]').value||0)})).filter(x=>x.nationality||x.persons);
 const natCheck=()=>{const sum=natReadRows().reduce((s,x)=>s+x.persons,0),pax=Math.max(1,+form.elements.pax.value||1);natTotal.textContent=sum===pax?"Total : "+sum+" sur "+pax+" personnes.":"Il manque "+(pax-sum)+" personne(s) sur "+pax+"."+"";natTotal.style.color=sum===pax?"":"#B3261E";return sum===pax};
 content.querySelector("#vs-nat-add").onclick=()=>natLine();
 const docInfo=content.querySelector("#vs-doc-info");
 const docLookup=async()=>{const ref=form.elements.doc_ref.value.trim();if(!ref){docInfo.textContent="";return}const q=await supabase.from("doc_documents").select("number,total_fcfa,status,doc_payments(amount_fcfa)").eq("number",ref).limit(1);if(q.error||!q.data||!q.data.length){docInfo.textContent=q.error?q.error.message:"Aucun document « "+ref+" ».";docInfo.style.color="#B3261E";return}const d=q.data[0],paid=(d.doc_payments||[]).reduce((s,p)=>s+Number(p.amount_fcfa||0),0),total=Number(d.total_fcfa||0);docInfo.style.color="";docInfo.textContent=d.number+" · total "+money(total)+" · déjà payé "+money(paid)+" · reste "+money(Math.max(0,total-paid))+" (lecture seule)"};
 form.elements.doc_ref.addEventListener("change",docLookup);
 form.elements.pax.addEventListener("input",natCheck);
 const datalistNat=content.querySelector("#vs-nat-list")||(()=>{const dl=document.createElement("datalist");dl.id="vs-nat-list";["Béninoise","Française","Américaine","Togolaise","Chinoise","Belge","Guadeloupéenne","Allemande","Non précisée"].forEach(v=>{const o=document.createElement("option");o.value=v;dl.appendChild(o)});content.appendChild(dl);return dl})();
 content.querySelector("#vs-new").onclick=()=>{form.reset();form.elements.id.value="";form.elements.visit_date.value=iso(new Date());form.elements.origin.value="terrain";natRows.innerHTML="";natLine("",1);natCheck();msg.textContent="";open("Noter une visite")};
 content.querySelector("#vs-close").onclick=()=>{wrap.hidden=true};
 content.querySelectorAll("[data-p]").forEach(x=>x.onclick=()=>visits(content,supabase,{...st,p:x.dataset.p}));
 const moisAdj=d=>{let m=st.m+d,y=st.y;if(m<0){m=11;y--}if(m>11){m=0;y++}visits(content,supabase,{...st,m,y})};
 content.querySelector("#vs-mprev")?.addEventListener("click",()=>moisAdj(-1));
 content.querySelector("#vs-mnext")?.addEventListener("click",()=>moisAdj(1));
 content.querySelector("#vs-my")?.addEventListener("change",e=>visits(content,supabase,{...st,y:+e.target.value}));
 content.querySelectorAll("[data-mm]").forEach(x=>x.onclick=()=>visits(content,supabase,{...st,m:+x.dataset.mm}));
 content.querySelectorAll("[data-yy]").forEach(x=>x.onclick=()=>visits(content,supabase,{...st,y:+x.dataset.yy}));
 const go=content.querySelector("#vs-go");if(go)go.onclick=()=>visits(content,supabase,{p:"custom",from:content.querySelector("#vs-f").value,to:content.querySelector("#vs-t").value});
 content.querySelectorAll("[data-e]").forEach(x=>x.onclick=async()=>{const r=all.find(y=>y.id===x.dataset.e);form.reset();form.elements.id.value=r.id;["visit_date","tour","client","pax","guide","source","income_xof","expenses_xof","notes","origin"].forEach(k=>form.elements[k].value=r[k]??"");form.elements.booking_ref.value=r.booking_id?"(réservation liée)":"";natRows.innerHTML="";const {data:nats}=await supabase.from("visit_nationalities").select("nationality,persons").eq("visit_id",r.id);(nats&&nats.length?nats:[{nationality:"",persons:""}]).forEach(n=>natLine(n.nationality,n.persons));natCheck();open("Modifier la visite")});
 content.querySelectorAll("[data-d]").forEach(x=>x.onclick=async()=>{if(!confirm("Supprimer cette visite ?"))return;const {error}=await supabase.from("visits").delete().eq("id",x.dataset.d);if(error){toast(error.message,1);return}toast("Visite supprimée");visits(content,supabase,st)});
 content.querySelector("#vs-csv").onclick=()=>{const H=["Date","Circuit ou lieu","Client","Personnes","Guide","Provenance","Recette FCFA","Dépenses FCFA","Remarques"],q=v=>'"'+String(v??"").replace(/"/g,'""')+'"';const csv="﻿"+[H.map(q).join(";")].concat(rows.map(r=>[r.visit_date,r.tour,r.client,r.pax,r.guide,r.source,r.income_xof,r.expenses_xof,r.notes].map(q).join(";"))).join("\r\n");const l=document.createElement("a");l.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));l.download="visites-afa-tours-"+a+"-"+b+".csv";document.body.appendChild(l);l.click();l.remove()};
 content.querySelector("#vs-pdf").onclick=async()=>{const bt=content.querySelector("#vs-pdf");bt.disabled=true;try{await (await import("./afa-pdf-loader.js")).pdf();await window.AFAPDF.preview({title:"Visites de l’agence",subtitle:content.querySelector(".vs-lab").textContent,file:"visites-afa-tours-"+a+"-"+b,blocks:[{t:"stats",v:[["Visites",String(rows.length)],["Personnes",String(pax)],["Recettes",money(inc)],["Résultat",money(inc-exp)]]},{t:"h",v:"Détail des visites"},{t:"table",head:["Date","Circuit ou lieu","Client","Pers.","Guide","Recette","Dépenses"],w:[1.2,2.2,1.8,.7,1.4,1.4,1.4],rows:rows.map(r=>[dow(r.visit_date),r.tour||"",r.client||"",String(r.pax),r.guide||"",money(r.income_xof),money(r.expenses_xof)])}]})}catch(e){toast(e.message,1)}bt.disabled=false};
 form.onsubmit=async e=>{e.preventDefault();const f=form.elements,id=f.id.value;const nats=natReadRows();
  if(!natCheck()){msg.textContent="Le total des nationalités doit égaler le nombre de personnes. Les champs restent modifiables.";return}
  if(nats.some(x=>!x.nationality||x.persons<1)){msg.textContent="Chaque ligne doit avoir une nationalité (ou « Non précisée ») et un nombre de personnes.";return}
  let booking_id=null;const ref=f.booking_ref.value.trim();
  if(ref&&ref!=="(réservation liée)"){const q=await supabase.from("bookings").select("id,reference").or("reference.ilike."+ref+",full_name.ilike.%"+ref+"%").limit(1);if(q.error){msg.textContent=q.error.message;return}if(!q.data||!q.data.length){msg.textContent="Aucune réservation trouvée pour « "+ref+" ». Vérifiez le code ou le nom.";return}booking_id=q.data[0].id}
  let document_id=null;const dref=f.doc_ref.value.trim();
  if(dref){const q=await supabase.from("doc_documents").select("id,number").eq("number",dref).limit(1);if(q.error){msg.textContent=q.error.message;return}if(!q.data||!q.data.length){msg.textContent="Aucun document « "+dref+" ». Vérifiez le numéro.";return}document_id=q.data[0].id}
  const row={document_id,visit_date:f.visit_date.value,tour:f.tour.value.trim(),client:f.client.value.trim(),pax:Math.max(1,+f.pax.value||1),guide:f.guide.value.trim(),source:f.source.value.trim(),income_xof:+f.income_xof.value||0,expenses_xof:+f.expenses_xof.value||0,notes:f.notes.value.trim(),origin:f.origin.value,booking_id:booking_id||(id?undefined:null)};
  if(row.booking_id===undefined)delete row.booking_id;
  msg.textContent="Enregistrement…";
  const r=id?await supabase.from("visits").update(row).eq("id",id).select("id").single():await supabase.from("visits").insert(row).select("id").single();
  if(r.error){msg.textContent=r.error.message;return}
  const vid=r.data.id;
  await supabase.from("visit_nationalities").delete().eq("visit_id",vid);
  const ins=await supabase.from("visit_nationalities").insert(nats.map(x=>({visit_id:vid,nationality:x.nationality,persons:x.persons})));
  if(ins.error){msg.textContent="Visite enregistrée, mais les nationalités n’ont pas été sauvegardées : "+ins.error.message;return}
  toast("Visite enregistrée");visits(content,supabase,st)};
}
