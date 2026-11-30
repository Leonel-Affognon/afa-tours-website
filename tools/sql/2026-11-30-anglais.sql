-- AFA TOURS : corrections de la version anglaise du contenu (table site_items)
-- À exécuter UNE fois, après validation de Coach Léonel.
begin;

-- 1. Orthographe américaine dans tous les textes anglais
update site_items set en = (
  regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    en::text,
    '\mprogramme\M','program','g'),
    '\mProgramme built with you\M','Itinerary built with you','g'),
    '\mneighbourhoods\M','neighborhoods','g'),
    '\mcolour\M','color','g'),
    '\msymbolises\M','symbolizes','g'),
    '\mhonours\M','honors','g'),
    '\mLodging not included\M','Accommodation not included','g'),
    '\mtravellers\M','travelers','g'),
    '\morganise\M','organize','g'),
    '\mfield expenses\M','on-site costs','g')
)::jsonb
where en is not null and en::text ~ '(programme|Programme built|neighbourhoods|colour|symbolises|honours|Lodging not included|travellers|organise\M|field expenses)';

-- 2. Vodun Days : formules anglaises = formules françaises (3, 5 et 7 jours)
update site_items set
  fr = jsonb_set(fr,'{description}', to_jsonb(replace(fr->>'description',
        'Chaque formule comprend le guide, les entrées et billets, et les frais de terrain ; la formule « avec transport » ajoute le chauffeur et le carburant.',
        'Chaque formule comprend le guide, les entrées et billets, et les frais de terrain. Le transport (chauffeur et carburant) peut être ajouté sur devis.'))),
  en = en
    || jsonb_build_object('packages',
'Discovery · 3 days | 350000 | AFA TOURS guide, entrance fees, tickets and on-site costs for three days. Meet on site in Ouidah.
Immersion · 5 days | 583000 | Guide, entrance fees, tickets and on-site costs over five days. Meet on site in Ouidah.
Full experience · 7 days | 817000 | Guidance throughout the festival, following the official program: guide, entrance fees, tickets and on-site costs. Meet on site in Ouidah.')
    || jsonb_build_object('description',
'From January 2 to 9, 2027, Ouidah welcomes the world to celebrate vodun: ceremonies, dances, masks and encounters. The official program has not been published yet: we will update it as soon as it is released, and your guided experience will follow the announced ceremonies. Guided places are limited: choose your package and book now. Every package includes the guide, entrance fees and tickets, and on-site costs. Transportation (driver and fuel) can be added on request. Estimated prices per person, confirmed in your quote. Accommodation not included.')
where slug='vodun-days' and kind='event';

-- 3. Séjours
update site_items set en = en || jsonb_build_object('route',
'Days 1-7 · the one-week program
Days 8-10 · road to the North
Days 11-13 · tailor-made discoveries
Day 14 · return and relaxation') where slug='s14' and kind='sejour';
update site_items set en = en || jsonb_build_object('name','Three weeks: Benin in depth',
  'route', replace(en->>'route','Week 2 · Centre and North','Week 2 · Central and Northern Benin')) where slug='s21' and kind='sejour';

-- 4. Formulations
update site_items set en = jsonb_set(en,'{stops}', to_jsonb(replace(en->>'stops','Zomaï hut: a pass nearby','Zomaï hut: a short stop nearby')))
  where slug='route-memoires' and kind='circuit';
update site_items set en = en || jsonb_build_object(
  'title','Dangbo: pottery and hot springs',
  'category','POTTERY · HOT SPRINGS · TRADITION',
  'stops','Dangbo pottery: the origin of this craft, then try it yourself
Hêtin Sota: discover its hot springs',
  'description','Dangbo is known for its pottery. You discover the origin of this craft, then get your hands into the clay and try it yourself. The day continues at Hêtin Sota, to discover its hot springs. The detailed program is confirmed with our team when you book.',
  'shortDescription','Dangbo, land of pottery: try the clay, then discover the hot springs of Hêtin Sota.')
  where slug='dangbo' and kind='circuit';

commit;
