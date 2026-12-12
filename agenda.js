import { supabase } from "./backend.js";
const root=document.getElementById("agendaGrid");
const safeHttpUrl=value=>{try{const url=new URL(value);return ["https:","http:"].includes(url.protocol)?url.href:"";}catch{return "";}};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fallbackVodun={
 id:"vodun-days-2027-fallback",slug:"vodun-days-2027",title:"Vodun Days 2027 – Ouidah",
 summary:"Du 2 au 9 janvier 2027, vivez les Vodun Days à Ouidah avec AFA TOURS : accompagnement, découverte du patrimoine et formules adaptées à votre séjour.",
 description:"Les Vodun Days reviennent à Ouidah du 2 au 9 janvier 2027.",
 location:"Ouidah, Bénin",country:"Bénin",city:"Ouidah",duration:"Du 2 au 9 janvier 2027",
 price_from:350000,ticket_price:null,currency:"XOF",
 cover_image:"https://www.gouv.bj/upload/images/albums/802360682082001736762573.jpg",
 gallery:["https://www.gouv.bj/upload/images/albums/037610193924001736715700.jpg","https://vodundays.bj/wp-content/uploads/2024/11/Ceremonie.jpg"],
 video_url:null,
 pricing_options:[
 {name:"Découverte – 3 jours",duration:"3 jours",price:350000,currency:"XOF",description:"Guide AFA TOURS, entrées, billets, places VIP de l’Arène et frais de terrain pour trois journées."},
 {name:"Immersion – 5 jours",duration:"5 jours",price:583000,currency:"XOF",description:"Guide, entrées, billets, places VIP de l’Arène et frais de terrain sur cinq journées."},
 {name:"Expérience complète – 7 jours",duration:"7 jours",price:817000,currency:"XOF",description:"Accompagnement tout au long du festival, selon le programme officiel : guide, entrées, billets, places VIP de l’Arène et frais de terrain."}
 ],
 event_start_date:"2027-01-02",event_end_date:"2027-01-09",organizer:"Organisateurs officiels des Vodun Days",
 booking_mode:"request",registration_url:null,
 contact_whatsapp:"",content_type:"festival",
 itinerary:"Temps forts publics du festival, animations culturelles, village Vodun Days et découverte du patrimoine de Ouidah. Le programme détaillé 2027 sera confirmé à sa publication officielle.",
 inclusions:"Accompagnement et coordination AFA TOURS selon la formule choisie.",
 exclusions:"Billets officiels, transport longue distance, hébergement, repas et dépenses personnelles sauf mention au devis.",
 meeting_point:"Ouidah – point de rendez-vous communiqué après confirmation"
};
/* Prix affichés seulement pour Porto-Novo et Adjarra (12 déc. 2026) */
const prixOk=item=>/porto.?novo|adjarra/i.test(String(item.city||item.location||""));
const currencyButton=(amount,currency="XOF")=>'<span class="afa-price-currency" data-price-currency data-amount="'+Number(amount)+'" data-base="'+esc(currency)+'"><button type="button" class="afa-price-currency-button" data-price-currency-toggle aria-expanded="false">Voir dans ma monnaie</button><span class="afa-price-currency-panel" data-currency-panel hidden><span class="afa-price-currency-value" data-currency-output="EUR">EUR : chargement…</span><span class="afa-price-currency-value" data-currency-output="USD">USD : chargement…</span><select aria-label="Choisir une autre devise" data-currency-select><option value="">Autre monnaie…</option></select><span class="afa-price-currency-value" data-currency-custom hidden></span><small data-currency-date>Taux indicatifs</small></span></span>';
const PROG_URL="docs/programme-vodun-days-2027.pdf";
const PROG_CSS=".prog-link{display:inline-block;background:none;border:0;padding:4px 0;margin:6px 0 0;font:inherit;font-weight:700;font-size:1.08rem;color:#fff;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:5px;cursor:pointer;min-height:44px}.prog-dlg{border:0;padding:0;width:min(960px,96vw);height:min(90vh,920px);max-height:92vh;border-radius:14px;overflow:hidden;background:#2A0C07;color:#fff}.prog-dlg::backdrop{background:rgba(20,6,3,.72)}.prog-dlg[open]{display:flex;flex-direction:column}.prog-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;flex:0 0 auto}.prog-bar>div{display:flex;align-items:center;gap:14px}.prog-new{color:#f3c79c;font-size:.9rem;text-decoration:none;white-space:nowrap}.prog-x{background:none;border:0;color:#fff;font-size:30px;line-height:1;cursor:pointer;padding:0 6px;min-width:44px;min-height:44px}.prog-dlg iframe{flex:1 1 auto;width:100%;border:0;background:#fff}";
function progDialog(){
 let d=document.getElementById("prog-dlg-js");if(d)return d;
 const st=document.createElement("style");st.textContent=PROG_CSS;document.head.appendChild(st);
 d=document.createElement("dialog");d.id="prog-dlg-js";d.className="prog-dlg";d.setAttribute("aria-label","Programme officiel Vodun Days 2027");
 d.innerHTML='<div class="prog-bar"><b>Programme officiel Vodun Days 2027</b><div><a class="prog-new" href="'+PROG_URL+'" target="_blank" rel="noopener">Ouvrir le PDF</a><button type="button" class="prog-x" aria-label="Fermer">&times;</button></div></div><iframe title="Programme officiel Vodun Days 2027" src="about:blank"></iframe>';
 document.body.appendChild(d);
 d.querySelector(".prog-x").addEventListener("click",()=>d.close());
 d.addEventListener("click",e=>{if(e.target===d)d.close();});
 d.addEventListener("close",()=>{d.querySelector("iframe").src="about:blank";});
 return d;
}
document.addEventListener("click",e=>{
 const b=e.target.closest&&e.target.closest("[data-prog-open]");if(!b)return;e.preventDefault();
 const d=progDialog();
 if(!d.showModal){window.open(PROG_URL,"_blank","noopener");return;}
 d.querySelector("iframe").src=PROG_URL;d.showModal();
});
async function loadAgenda(){
 if(!root)return;
 let data=[];
 try{
  const result=await Promise.race([
   supabase.from("tours").select("id,slug,title,summary,description,location,country,city,duration,price_from,ticket_price,currency,cover_image,gallery,video_url,pricing_options,event_start_date,event_end_date,organizer,booking_mode,content_type,itinerary,inclusions,exclusions,meeting_point").eq("status","published").in("content_type",["festival","event"]).order("event_start_date",{ascending:true,nullsFirst:false}),
   new Promise((_,reject)=>setTimeout(()=>reject(new Error("timeout")),8000))
  ]);
  if(result.error)throw result.error;
  data=result.data||[];
 }catch(error){console.warn("Agenda fallback",error);data=[fallbackVodun];}
 if(!data.length)data=[fallbackVodun];
 root.innerHTML=data.map(item=>{
  const tr=window.AFA_TRANSLATE?window.AFA_TRANSLATE(item,["title","summary","description","itinerary","inclusions","exclusions"]):item;const title=esc(tr.title),slug=encodeURIComponent(item.slug||"festival");
  const date=item.event_start_date?new Date(item.event_start_date+"T12:00:00").toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"}):"Dates à confirmer";
  const end=item.event_end_date?new Date(item.event_end_date+"T12:00:00").toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"}):"";
  const cover=safeHttpUrl(item.cover_image||"");
  const photos=Array.isArray(item.gallery)?item.gallery.filter(x=>safeHttpUrl(x)).slice(0,6):[];
  const video=safeHttpUrl(item.video_url||"");
  const direct=video&&/\.(mp4|webm)(?:[?#]|$)/i.test(new URL(video).pathname);
  const videoBlock=direct?'<section class="festival-film"><div><p class="section-kicker">EN VIDÉO</p><h3>Un aperçu du festival</h3><p>Découvrez l’ambiance des éditions précédentes.</p></div><video controls playsinline preload="metadata" poster="'+esc(cover)+'"><source src="'+esc(video)+'">Votre navigateur ne prend pas en charge la vidéo.</video></section>':"";
  const prices=Array.isArray(item.pricing_options)?item.pricing_options:[];
  const packages=prices.length?'<section class="festival-packages"><p class="section-kicker">NOS FORMULES</p><h3>Choisissez votre expérience</h3><div class="festival-package-grid">'+prices.map((p,i)=>'<article class="festival-package"><span class="package-index">0'+(i+1)+'</span><h4>'+esc(p.name||"Formule")+'</h4><p class="package-duration">'+esc(p.duration||"")+'</p><p>'+esc(p.description||"")+'</p><p class="package-price">'+(prixOk(item)&&p.price?Number(p.price).toLocaleString("fr-FR")+' '+esc(p.currency||"XOF")+' '+currencyButton(p.price,p.currency||"XOF"):"Tarif sur demande")+'</p><a class="button" href="contact.html?event='+slug+'&formula='+encodeURIComponent(p.name||"")+'#booking">Réserver chez AFA TOURS</a></article>').join("")+'</div><p class="festival-note">Tarif communiqué sur devis. Nous confirmons avec vous le programme et les prestations avant validation.</p></section>':"";
  const gallery=photos.length?'<section class="festival-gallery"><p class="section-kicker">EN IMAGES</p><h3>Souvenirs des éditions précédentes</h3><div class="festival-photo-grid">'+photos.map((url,i)=>'<figure><img src="'+esc(url)+'" alt="'+title+' – photo '+(i+1)+'" loading="lazy" decoding="async"><figcaption>Édition précédente</figcaption></figure>').join("")+'</div></section>':"";
  const itinerary=esc(tr.itinerary||tr.description||"");
  const inclusions=esc(tr.inclusions||"");
  const exclusions=esc(tr.exclusions||"");
  return '<article class="festival-feature"><div class="festival-cover" style="'+(cover?'background-image:url(&quot;'+esc(cover)+'&quot;)':"")+'"><div class="festival-cover-shade"></div><div class="festival-cover-copy"><span class="festival-tag">FESTIVAL · OUIDAH</span><h2>'+title+'</h2><p>'+esc(tr.summary||"")+'</p><div class="festival-dates">'+esc(date)+(end?" — "+esc(end):"")+'</div>'+(item.slug==="vodun-days-2027"?'<button type="button" class="prog-link" data-prog-open>Voir le programme</button>':"")+'<a class="button" href="contact.html?event='+slug+'#booking">Organiser mon séjour avec AFA TOURS</a></div></div><div class="festival-body"><section class="festival-intro"><p class="section-kicker">VOTRE RENDEZ-VOUS CULTUREL</p><h3>Vivez Ouidah au rythme du Vodun</h3><p>'+esc(tr.description||tr.summary||"")+'</p><div class="festival-facts"><span><b>Lieu</b> Ouidah, Bénin</span><span><b>Dates</b> '+esc(date)+(end?" – "+esc(end):"")+'</span><span><b>Organisation</b> AFA TOURS</span></div></section>'+videoBlock+packages+'<section class="festival-practical"><div><p class="section-kicker">INFORMATIONS PRATIQUES</p><h3>Préparez votre visite</h3><p>'+itinerary+'</p></div><div><h4>Inclus</h4><p>'+inclusions+'</p><h4>Non inclus</h4><p>'+exclusions+'</p><p><b>Rendez-vous :</b> '+esc(item.meeting_point||"Ouidah, point communiqué après confirmation")+'</p></div></section>'+gallery+'<section class="festival-final-cta"><h3>Vous souhaitez participer ?</h3><p>Contactez directement AFA TOURS pour choisir votre formule et organiser votre réservation.</p><a class="button" href="contact.html?event='+slug+'#booking">Faire ma réservation</a></section></div></article>';
 }).join("");
}
loadAgenda();
