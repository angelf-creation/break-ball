import { useCallback } from 'react';
import { store, useStore } from './state/store';

/**
 * English and Hungarian. English stays written where it is used (the second argument of t), so
 * it is always the fallback; Hungarian lives here, in one place, keyed by where it appears.
 * The choice is kept on this device, like every other setting.
 */
export type Lang = 'en' | 'hu';

type Vars = Record<string, string | number>;
const fill = (s: string, v?: Vars) => (v ? s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? '')) : s);

/** outside React (notices, media titles): the language right now */
export function tr(key: string, en: string, vars?: Vars): string {
  return fill(store.get().lang === 'hu' ? HU[key] ?? en : en, vars);
}

/** in components: re-renders when the language changes */
export function useT() {
  const lang = useStore((s) => s.lang);
  return useCallback((key: string, en: string, vars?: Vars) => fill(lang === 'hu' ? HU[key] ?? en : en, vars), [lang]);
}

/** the locale for dates and times */
export const locale = (lang: Lang) => (lang === 'hu' ? 'hu-HU' : undefined);

/** "5 min", "1 h 5 min" / "5 perc", "1 óra 5 perc" */
export function fmtMinutes(sec: number, lang: Lang): string {
  const min = lang === 'hu' ? 'perc' : 'min';
  const hr = lang === 'hu' ? 'óra' : 'h';
  if (sec > 0 && sec < 60) return `1 ${min}`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} ${min}` : `${Math.floor(m / 60)} ${hr}${m % 60 ? ` ${m % 60} ${min}` : ''}`;
}

/** "1 break", "3 breaks" / "1 szünet", "3 szünet" (Hungarian keeps the singular after a number) */
export function fmtBreaks(n: number, lang: Lang): string {
  if (lang === 'hu') return `${n} szünet`;
  return `${n} ${n === 1 ? 'break' : 'breaks'}`;
}

const HU: Record<string, string> = {
  // ---- top bar
  'lang.button': 'EN',
  'lang.switch': 'Switch to English',
  'hud.didYouKnow': 'Tudtad?',
  'hud.aboutDefault': 'Tudtad? Az alapanimációról',
  'hud.aboutArtist': 'Tudtad? {name}',
  'hud.calendar': 'Meditációs naptár',
  'hud.soundOn': 'Hang bekapcsolva: hangerő és keverő',
  'hud.soundOff': 'Hang kikapcsolva: hangerő és keverő',
  'hud.musicTurnOff': 'Zene kikapcsolása',
  'hud.musicTurnOn': 'Zene bekapcsolása',
  'hud.musicOn': 'A zene szól',
  'hud.musicOff': 'A zene ki van kapcsolva',
  'hud.material': 'Anyag',
  'hud.pattern': 'Minta',
  'hud.artist': 'Művész',
  'hud.sessions': 'Meditáció',
  'hud.controls': 'Vezérlők',
  'hud.dragHint': 'Húzással döntheted a gömböt · kattintással megérintheted',
  'holiday.greeting': 'Boldog ünnepeket!',
  'wordmark.subline': 'Lassú légzés · Lágy fókusz',
  'scene.noWebgl': 'A WebGL nem érhető el ezen az eszközön vagy böngészőben.',

  // ---- pickers
  'pick.shuffle': 'Véletlen anyag',
  'pick.shuffleTitle': 'Keverés: válassz nekem egyet',
  'pick.shuffleShort': 'Keverés',
  'pick.groups': 'Anyagcsoportok',
  'pick.artists': 'Művészek és történetük',

  // ---- sound
  'sound.on': 'Hang bekapcsolva',
  'sound.enable': 'Hang bekapcsolása',
  'sound.vol': 'Hang',
  'sound.volume': 'Hangerő',
  'sound.comfortOn': 'Kímélő mód be',
  'sound.comfortOff': 'Kímélő mód ki',
  'sound.comfortHint': 'Lassabb mozgás, lágyabb fény.',
  'sound.music': 'Zene',
  'sound.musicVolume': 'A zene hangereje',
  'sound.orb': 'Gömb',
  'sound.materialSound': 'Az anyag hangja',
  'sound.breathCues': 'Légzésjelzés',
  'sound.nature': 'Természet',
  'sound.rain': 'Eső',
  'sound.wind': 'Szél',
  'sound.waves': 'Hullámok',
  'sound.birds': 'Madárcsicsergés',
  'sound.fire': 'Tűz',
  'sound.frequencies': 'Frekvenciák',
  'sound.tone40': 'Tiszta hang · 40 Hz',
  'sound.tone40Note': 'Nagyon mély: a kis hangszórók talán meg sem szólaltatják.',
  'sound.tone136': 'Tiszta hang · 136,1 Hz',
  'sound.binaural': 'Binaurális · 6 Hz különbség',
  'sound.binauralNote': 'Fejhallgató kell hozzá: a két fül kissé eltérő hangot hall.',
  'sound.reset': 'Szintek visszaállítása',

  // ---- sessions and breathing
  'sess.breath': 'Légzés',
  'sess.breathPattern': 'Légzésminta',
  'sess.length': 'Hossz · perc',
  'sess.lengthAria': 'A meditáció hossza',
  'sess.end': 'Meditáció befejezése',
  'sess.endShort': 'Befejezés',
  'sess.begin': 'Kezdés',
  'session.free': 'Szabad',
  'session.min': '{n} perc',
  'breath.simple': 'Egyszerű',
  'breath.simple.hint': '5 be · 8 ki',
  'breath.478': '4-7-8',
  'breath.478.hint': '4 be · 7 benntartás · 8 ki',
  'phase.inhale': 'lélegezz be',
  'phase.hold': 'tartsd bent',
  'phase.exhale': 'lélegezz ki',

  // ---- calendar
  'cal.weekdays': 'H,K,Sze,Cs,P,Szo,V',
  'cal.privacy': 'Nem használjuk és nem tároljuk az adataidat.',
  'cal.privacyMore': 'A haladásod csak ezen az eszközön tárolódik. Ha törlöd a böngészőadatokat, ez is törlődik.',
  'cal.prev': 'Előző hónap',
  'cal.next': 'Következő hónap',
  'cal.monthAria': 'Szünetek, {month}',
  'cal.today': 'Ma',
  'cal.ofPlanned': '{done} (terv: {planned})',
  'cal.minShort': 'p',
  'cal.minLong': ' perc',
  'cal.session': 'Meditáció',

  // ---- notices after a session
  'notice.done': 'A meditáció véget ért · nyugodtan, lassan térj vissza',
  'notice.first': 'Megvan az első szünet: {m} perc lassú légzés, elmentve a naptáradba.',
  'notice.week': 'Hűha, egy egész hét, amikor teret adtál magadnak. Csak így tovább!',
  'notice.today': 'Ma már {n} szünet ({min} perc): igazi lélegzetnyi tér az elmédnek.',
  'notice.plain': '{m} perc · a meditáció véget ért, nyugodtan, lassan térj vissza',

  // ---- Did you know?
  'card.didYouKnow': 'Tudtad?',
  'card.close': 'A Tudtad? bezárása',
  'card.source': 'Forrás:',

  // ---- material groups and materials
  'group.light': 'Fény',
  'group.glass': 'Folyékony',
  'group.mineral': 'Ásvány',
  'group.soft': 'Puha',
  'group.organic': 'Élő',
  'group.atmosphere': 'Légkör',
  'material.default': 'Eredeti',
  'material.default.hint': 'A te animációd',
  'material.glass': 'Üveg',
  'material.glass.hint': 'Fénytörés, szín az üveg testében',
  'material.water': 'Víz',
  'material.water.hint': 'Hullámok kattintásra és húzásra',
  'material.bubble': 'Szappanbuborék',
  'material.bubble.hint': 'Lebegő szappanhártya, lassan lefolyó színsávokkal; érintsd meg, és behorpad, megremeg',
  'material.ink': 'Tinta',
  'material.ink.hint': 'Fekete tinta süllyed a tiszta vízben; koppints újabb cseppért, húzással kavard meg',
  'material.ferro': 'Ferrofluid',
  'material.ferro.hint': 'Fekete mágneses folyadék; érintsd meg és tartsd, hogy felálljanak a tüskék',
  'material.powder': 'Világűr',
  'material.powder.hint': 'Finom csillagporból álló, lassan forgó galaxis',
  'material.ice': 'Jég',
  'material.ice.hint': 'Kék, repedezett, lassan olvadó jég; érintsd meg, és új repedés fut szét rajta',
  'material.jelly': 'Zselé',
  'material.jelly.hint': 'Átlátszó, remegő zselé; érintsd vagy pöccintsd meg, és összenyomódik, megnyúlik',
  'material.pillow': 'Párna',
  'material.pillow.hint': 'Könnyű párna puha bouclé szövetből; a minták és a művészek rányomódnak',
  'material.medusa': 'Medúza',
  'material.medusa.hint': 'Medúzák a mély, fekete vízben',
  'material.flower': 'Orchidea',
  'material.flower.hint': 'Lélegző orchidea szentjánosbogarakkal',
  'material.mushroom': 'Gomba',
  'material.mushroom.hint': 'Pszichedelikus gomba: folyékony szín áramlik lassan a kalapján és a lemezein',
  'material.root': 'Gyökér',
  'material.root.hint': 'Lila és kék gyökerek, amelyek lélegeznek és olvadnak, mint egy gombás utazásban',
  'material.frost': 'Jégvirág',
  'material.frost.hint': 'Jégvirágok tiszta üvegen, mögöttük a nap; érintsd meg az üveget, és ott nő a jégvirág',
  'material.snow': 'Hógömb',
  'material.snow.hint': 'Karácsonyi hógömb; húzással fordítsd és rázd meg, és nézd, ahogy kavarog, majd leül a hó',
  'material.fire': 'Tábortűz',
  'material.fire.hint': 'Tábortűz egy tó partján alkonyatkor, üveggömbbe zárva',
  'material.lamp': 'Anya lámpája',
  'material.lamp.hint': 'Átlátszó üveggyöngyök egy izzó körül; koppints, és meleg, otthonos fénnyel felgyullad, húzd végig az ujjad a gyöngyökön, és csilingelnek',
  'material.starfall': 'Csillaghullás',
  'material.starfall.hint': 'Tiszta éjszakai égbolt hulló csillagokkal; koppints, és hullik egy',
  'material.dust': 'Por',
  'material.dust.hint': 'Lebegő, örvénylő porszemek',
  'material.wrap': 'Buborékfólia',
  'material.wrap.hint': 'Pukkaszd ki a buborékokat: koppints egyre, vagy húzd végig rajtuk az ujjad; lassan újra megtelnek',

  // ---- patterns
  'pattern.opcell': 'Eredeti op-sejt',
  'pattern.opcell.hint': 'A te animációd + ívelt, sejtes kupola',
  'pattern.moire': 'Op-art moiré',
  'pattern.moire.hint': 'Finom vonalrácsok, amelyek színsávokká lüktetnek',
  'pattern.cymatic': 'Harmonikus kimatika',
  'pattern.cymatic.hint': 'Szimmetrikus állóhullám-csomópontok',
  'pattern.ganzfeld': 'Ganzfeld tiszta mező',
  'pattern.ganzfeld.hint': 'Határok nélküli fénymező',

  // ---- artists
  'artist.default.label': 'Ang.Elf',
  'artist.default.name': 'Ang.Elf',
  'artist.default.dates': 'Alapértelmezett · a Break Ball alkotója',
  'artist.default.history':
    'Egyszerű animációs kísérletként indult, aztán ebbé nőtte ki magát. A következő lépésekben még több valós, analóg felvétel, fotó és sok más kerül bele. Ang.Elf fénnyel, fotóval és mozgással dolgozik, és még az út elején jár. Következő lépésként analóg filmmel kísérletezik, amelyet kézzel alakít üveggel és tintával, majd digitális mozgással ötvöz, de mindig az analóg vezet: a szemcse, az elkenődés és a szerencsés véletlen többet ér a csiszoltságnál. Ami mindezt összeköti, az a nyugalom: megérinthető művészet, amely lelassít. A Break Ball is egy ilyen tanulmányként indult, egyetlen egyszerű vággyal: egy megnyugtató szünet, mindenkinek, ingyen.',
  'artist.default.inOrb': 'Fényes gömb, körbefutó animációval: húzd, hogy megdöntsd, és a túloldala halványan átdereng a felszínén.',
  'artist.turrell.dates': 'szül. 1943',
  'artist.turrell.history':
    'Turrell a Pomona College-ban észleléspszichológiát tanult, mellette matematikát, geológiát és csillagászatot, első fényvetítéseit pedig a UC Irvine-on készítette. 1966-ban az FBI letartóztatta, mert fiatal férfiaknak segített elkerülni a vietnámi háborús behívót, és rövid börtönbüntetést töltött. Köszi, FBI. Ahogy ő mondja: „Művemnek nincs tárgya, nincs képe és nincs fókusza. Amit nézel, az te magad vagy, ahogy nézel.”',
  'artist.turrell.inOrb': 'Éles szélű, lapos égbolt-korong a gömbbe vágva, körülötte rejtett fényű lépcsőfokok gyűrűi, amelyek kéken, lilán és bíborosan izzanak, és lassan színt váltanak, a skyspace-ek és az Aten Reign nyomán.',
  'artist.janssens.dates': 'szül. 1956 · Brüsszel',
  'artist.janssens.history':
    'Janssens olyan sűrű, színes köddel tölti meg a termeket, hogy a falak eltűnnek. Nem akarja irányítani, ki mit érez benne: van, akinek kísérlet vagy szobor, van, aki szorongani kezd, és olyan párokról is hallott, akik az ő ködében ismerkedtek meg, majd összeházasodtak. Szerinte minden azon múlik, ki hogyan van jelen, és mit alkot az agya abban a pillanatban.',
  'artist.janssens.inOrb': 'A gömb öntött dikroikus üveggé válik, hullámos, mint a kiöntött víz: borostyán, sárgászöld és halvány opál, amelyek forgás közben más színekbe csúsznak át, rajta pedig egy szivárványos szélű, cián fénytócsa sodródik.',
  'artist.cruzdiez.dates': '1923-2019',
  'artist.cruzdiez.history':
    'Cruz-Diez olyan művésznek tartotta magát, aki egy tudós fegyelmével dolgozik: „A műveimben semmi sincs a véletlenre bízva.” Mindent megtervezett és beprogramozott; a szabadság és az érzelem csak a színek kiválasztásakor kapott helyet, egyetlen szabállyal: pontosan azt mondja, amit akar. Ahogy ő fogalmazott: „Nem ihletet kapok: elmélkedem.”',
  'artist.cruzdiez.inOrb': 'A gömb Physichromie-vá válik: finom függőleges lamellák kék, narancs és türkiz színmezők előtt, a hátoldalán zöld rombuszok. A színek elmozdulnak, ahogy a gömb fordul, és ahogy te mozogsz.',
  'artist.eliasson.dates': 'szül. 1967',
  'artist.eliasson.history':
    'Eliasson a rá ható művészek között Bruce Naumant, James Turrellt és Robert Irwint említi. Az 1998-as Berlini Biennálén egy ötletét úgy próbálta ki, hogy a Múzeum-sziget melletti hídról egy marék port szórt a Spree folyóba. Ő indította el a Little Sunt is: ezt a napelemes lámpát Kickstarteren kezdte, hogy fényt vigyen az etiópiai, áramhálózat nélküli közösségeknek. Mára globális alapítvánnyá nőtt, ahol minden vásárlás mellé jut egy lámpa, amelyet helyben megfizethető áron kap meg valaki, akinek szüksége van rá.',
  'artist.eliasson.inOrb': 'A gömb az ő geodéziai gömbjeinek egyikévé válik: acélrudak és kék dikroikus üveg egy lámpa körül, benne egy kisebb, lassan forgó gömb, a váza pedig fényszilánkokként vetül a szobára.',
  'artist.pashgian.dates': 'szül. 1934',
  'artist.pashgian.history':
    'Pashgian öntés előtt közvetlenül a folyékony gyantába keverte a pigmentet, így a szín mélyen az anyag belsejében ül, nem a felszínén. Az áthaladó fény megvilágítja ezt a lebegő színt, és a szobor mintha valahonnan belülről izzana.',
  'artist.pashgian.inOrb': 'Csiszolt gyantagömb, szinte mozdulatlan. A szín középen a legsűrűbb, a perem felé a semmibe halványul.',
  'artist.corse.dates': 'szül. 1945',
  'artist.corse.history':
    '„Mindig úgy gondoltam, hogy a festészet lényege nem a festék”, mondja Corse. Több mint ötven éve a festészeten keresztül kutatja a fényt és az észlelést: olyan módszereket és anyagokat talál ki, amelyekben a fény egyszerre a mű témája és anyaga, így az energiája túlnyúlik a vászon felszínén.',
  'artist.corse.inOrb': 'Mikrogyöngyökből álló, fényvisszaverő felület. A megvilágított sáv követi a mutatót, így csak mozgással láthatod az egész felületet.',
};
