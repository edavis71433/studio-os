// ── One time zone for the business (builder item 998) ──
// Every day and clock goes by the zone kept with the address (lib/studio_clock.ts), and that started as Pacific for
// everybody, with no page to change it. Bookings had a menu of its own, which changed nothing else. The zone is picked once
// now, in Business details, and Bookings goes by the same one (routes/content.ts handleLocation keeps the two together).
// Here: what the address says about it, and the words for a business whose clocks don't agree. Nothing changes by itself:
// each question comes with buttons, and a time that is set already keeps its moment. All of it pure; what is read and kept is
// in lib/business_zone.ts.
import { zoneWords } from './booking_words.ts';
import { knownTimeZone } from './zoned_time.ts';

/** A name the clock knows. An unknown one would stop everything that writes a date. Pure. */
export const knownZone = (z: unknown): boolean => typeof z === 'string' && knownTimeZone(z);

const P = 'America/Los_Angeles', M = 'America/Denver', C = 'America/Chicago', E = 'America/New_York';
/** Each state, its clocks, the larger part's first. */
const STATES: Record<string, [string, ...string[]]> = {
  AL: ['Alabama', C], AK: ['Alaska', 'America/Anchorage'], AZ: ['Arizona', 'America/Phoenix', M], AR: ['Arkansas', C], CA: ['California', P], CO: ['Colorado', M], CT: ['Connecticut', E],
  DE: ['Delaware', E], DC: ['Washington, DC', E], FL: ['Florida', E, C], GA: ['Georgia', E], HI: ['Hawaii', 'Pacific/Honolulu'], ID: ['Idaho', M, P], IL: ['Illinois', C], IN: ['Indiana', E, C],
  IA: ['Iowa', C], KS: ['Kansas', C, M], KY: ['Kentucky', E, C], LA: ['Louisiana', C], ME: ['Maine', E], MD: ['Maryland', E], MA: ['Massachusetts', E], MI: ['Michigan', E, C], MN: ['Minnesota', C],
  MS: ['Mississippi', C], MO: ['Missouri', C], MT: ['Montana', M], NE: ['Nebraska', C, M], NV: ['Nevada', P, M], NH: ['New Hampshire', E], NJ: ['New Jersey', E], NM: ['New Mexico', M], NY: ['New York', E],
  NC: ['North Carolina', E], ND: ['North Dakota', C, M], OH: ['Ohio', E], OK: ['Oklahoma', C], OR: ['Oregon', P, M], PA: ['Pennsylvania', E], RI: ['Rhode Island', E], SC: ['South Carolina', E],
  SD: ['South Dakota', C, M], TN: ['Tennessee', C, E], TX: ['Texas', C, M], UT: ['Utah', M], VT: ['Vermont', E], VA: ['Virginia', E], WA: ['Washington', P], WV: ['West Virginia', E], WI: ['Wisconsin', C], WY: ['Wyoming', M],
};
// The towns that settle it where a state has two. In the first group the smaller part is a few towns, all named here, so any
// other town is on the state's own clock. In the second a town that isn't named could be on either, so both are offered.
const FEW: Record<string, string> = {
  AZ: 'chinle,fort defiance,ganado,kayenta,saint michaels,tuba city,window rock',
  KS: 'goodland,sharon springs,syracuse,tribune',
  MI: 'bessemer,caspian,crystal falls,iron mountain,iron river,ironwood,kingsford,menominee,norway,wakefield',
  NV: 'jackpot,west wendover',
  OR: 'jordan valley,nyssa,ontario,vale',
  TX: 'anthony,canutillo,clint,dell city,el paso,fabens,fort hancock,horizon city,san elizario,sierra blanca,socorro,tornillo,vinton',
};
const TOWNS: Record<string, [string, string]> = {   // on the state's first clock, on its second
  FL: ['altamonte springs,apopka,boca raton,boynton beach,bradenton,brandon,cape coral,clearwater,clermont,coconut creek,coral gables,coral springs,cutler bay,davie,daytona beach,deerfield beach,delray beach,deltona,doral,fort lauderdale,fort myers,fort pierce,gainesville,hallandale beach,hialeah,hollywood,homestead,jacksonville,jupiter,key west,kissimmee,lake mary,lake worth,lakeland,largo,lauderhill,margate,melbourne,miami,miami beach,miami gardens,miramar,naples,north miami,north port,ocala,ocoee,orlando,ormond beach,oviedo,palm bay,palm beach,palm beach gardens,palm coast,pembroke pines,pinellas park,plant city,plantation,pompano beach,port charlotte,port orange,port saint joe,port saint lucie,punta gorda,riverview,saint augustine,saint cloud,saint petersburg,sanford,sarasota,sebastian,spring hill,stuart,sunrise,tallahassee,tamarac,tampa,tarpon springs,the villages,titusville,venice,vero beach,wellington,wesley chapel,west palm beach,weston,winter garden,winter haven,winter park,winter springs',
    'blountstown,bonifay,callaway,cantonment,chipley,crestview,defuniak springs,destin,fort walton beach,freeport,gulf breeze,lynn haven,marianna,mary esther,mexico beach,milton,miramar beach,navarre,niceville,pace,panama city,panama city beach,pensacola,pensacola beach,rosemary beach,santa rosa beach,seaside,shalimar,valparaiso,wewahitchka'],
  ID: ['ammon,blackfoot,boise,burley,caldwell,chubbuck,driggs,eagle,emmett,fruitland,garden city,hailey,idaho falls,jerome,ketchum,kuna,mccall,meridian,middleton,mountain home,nampa,payette,pocatello,preston,rexburg,rigby,rupert,salmon,star,sun valley,twin falls,weiser',
    'athol,bonners ferry,coeur d’alene,cottonwood,dalton gardens,grangeville,hayden,hayden lake,kamiah,kellogg,kooskia,lapwai,lewiston,moscow,orofino,osburn,pinehurst,plummer,ponderay,post falls,potlatch,priest river,rathdrum,saint maries,sandpoint,spirit lake,wallace,worley'],
  IN: ['anderson,avon,bloomington,brownsburg,carmel,clarksville,columbus,crawfordsville,elkhart,fishers,fort wayne,franklin,goshen,granger,greenfield,greenwood,indianapolis,jeffersonville,kokomo,lafayette,lawrence,lebanon,logansport,marion,mishawaka,muncie,new albany,new castle,noblesville,peru,plainfield,richmond,seymour,shelbyville,south bend,speedway,terre haute,vincennes,wabash,warsaw,west lafayette,westfield,zionsville',
    'boonville,cedar lake,chesterton,crown point,dyer,east chicago,evansville,gary,griffith,hammond,highland,hobart,knox,la porte,lake station,laporte,lowell,merrillville,michigan city,mount vernon,munster,newburgh,portage,princeton,rockport,saint john,schererville,tell city,valparaiso,whiting,winfield'],
  KY: ['ashland,bardstown,berea,corbin,covington,cynthiana,danville,elizabethtown,erlanger,florence,fort mitchell,fort thomas,frankfort,georgetown,independence,jeffersontown,lawrenceburg,lexington,london,louisville,middlesboro,morehead,mount sterling,mount washington,newport,nicholasville,paris,pikeville,radcliff,richmond,saint matthews,shelbyville,shepherdsville,shively,somerset,versailles,winchester',
    'bowling green,franklin,glasgow,henderson,hopkinsville,leitchfield,madisonville,mayfield,murray,oak grove,owensboro,paducah,princeton,russellville'],
  NE: ['beatrice,bellevue,blair,columbus,crete,elkhorn,fremont,grand island,gretna,hastings,holdrege,kearney,la vista,lexington,lincoln,mccook,nebraska city,norfolk,north platte,omaha,papillion,plattsmouth,ralston,seward,south sioux city,valentine,wahoo,wayne,york',
    'alliance,bayard,bridgeport,chadron,crawford,gering,gordon,grant,hemingford,hyannis,imperial,kimball,mitchell,ogallala,rushville,scottsbluff,sidney'],
  ND: ['bismarck,carrington,casselton,devils lake,fargo,grafton,grand forks,horace,jamestown,lincoln,mandan,mayville,minot,new town,rugby,stanley,tioga,valley city,wahpeton,watford city,west fargo,williston',
    'beach,belfield,bowman,dickinson,hettinger,killdeer,medora,mott,new england,richardton'],
  SD: ['aberdeen,brandon,brookings,canton,chamberlain,dell rapids,harrisburg,huron,madison,milbank,mitchell,mobridge,pierre,sioux falls,sisseton,tea,vermillion,watertown,winner,yankton',
    'belle fourche,black hawk,box elder,custer,deadwood,hill city,hot springs,kadoka,keystone,lead,lemmon,martin,philip,piedmont,pine ridge,rapid city,spearfish,sturgis,summerset,wall,whitewood'],
  TN: ['ashland city,bartlett,bolivar,brentwood,brownsville,clarksville,collierville,columbia,cookeville,crossville,dickson,dyersburg,franklin,gallatin,germantown,goodlettsville,hendersonville,jackson,la vergne,lawrenceburg,lebanon,lewisburg,manchester,martin,mcminnville,memphis,millington,mount juliet,murfreesboro,nashville,nolensville,paris,portland,pulaski,savannah,shelbyville,smyrna,sparta,spring hill,springfield,thompsons station,tullahoma,union city,white house,winchester',
    'alcoa,athens,bean station,blountville,bristol,chattanooga,church hill,cleveland,clinton,collegedale,dandridge,dayton,east ridge,elizabethton,erwin,farragut,gatlinburg,greeneville,harriman,hixson,jefferson city,johnson city,jonesborough,kingsport,kingston,knoxville,lenoir city,loudon,madisonville,maryville,morristown,mountain city,newport,oak ridge,ooltewah,pigeon forge,powell,red bank,rockwood,rogersville,sevierville,signal mountain,soddy daisy,sweetwater,tazewell,townsend'],
};
const plain = (x: unknown) => String(x ?? '').toLowerCase().replace(/[.’'`]/g, '’').replace(/’/g, '').replace(/[^a-z]+/g, ' ').trim();
const town = (x: unknown) => plain(x).replace(/^st /, 'saint ').replace(/^ft /, 'fort ').replace(/^mt /, 'mount ').replace(/ st /, ' saint ');
const listed = (list: string, t: string) => list.split(',').some((x) => plain(x) === t);

/** What an address says about its clock: the place to name, and the one zone it is on, or the two it could be on. None for a
 *  place outside the states, or an address with no state. Pure. */
export function zonesOf(address: { city?: unknown; region?: unknown } | null | undefined): { place: string; zones: string[] } | null {
  const s = plain(address?.region).replace(/ /g, '');
  if (!s) return null;
  const key = Object.keys(STATES).find((k) => k.toLowerCase() === s || plain(STATES[k][0]).replace(/ /g, '') === s) || (s === 'washingtondc' || s === 'districtofcolumbia' ? 'DC' : '');
  if (!key) return null;
  const [name, ...zones] = STATES[key], t = town(address?.city), city = String(address?.city ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (zones.length === 1) return { place: name, zones };
  if (FEW[key] !== undefined) return t ? listed(FEW[key], t) ? { place: city, zones: [zones[1]] } : { place: city, zones: [zones[0]] } : { place: name, zones };
  const on = t ? TOWNS[key].map((l) => listed(l, t)) : [false, false];
  return on[0] === on[1] ? { place: name, zones } : { place: city, zones: [zones[on[0] ? 0 : 1]] };
}

/** The zone a new site starts on: the one its town says, when it says one. Nothing is set for later there yet, so it is put in
 *  without a question; the menu in Business details shows it. Pure. */
export const zoneOfPlace = (address: { city?: unknown; region?: unknown } | null | undefined): { timezone?: string } => {
  const by = zonesOf(address);
  return by && by.zones.length === 1 ? { timezone: by.zones[0] } : {};
};

export interface ClockAsk { zone: string; words: string; say: string; offers: Array<{ zone: string; label: string; keep?: true }> }
export interface Clocks { site?: string | null; bookings?: string | null; address?: { city?: unknown; region?: unknown } | null; kept?: string }
/** What an owner said no to: the place, and the clock they stay on. A new address, or another clock, is asked about again. Pure. */
export const keptKey = (c: Clocks): string => { const by = zonesOf(c.address); return by && c.site ? `${by.place}|${zoneWords(c.site)}` : ''; };
/** What Business details and Bookings say about the business's clock, with a button for each answer: when Bookings' own record
 *  says another zone than the rest (`site`), and when the address is on another clock than the one picked. `say` is '' when all
 *  agree, and two zones that show the same clock agree. `zone` is the one bookings are on now. Pure. */
export function clockAsk(c: Clocks): ClockAsk {
  const w = zoneWords, site = c.site || c.bookings || P, zone = c.bookings || site, same = (a: string, b: string) => w(a) === w(b), use = (z: string) => ({ zone: z, label: `Use ${w(z)}` });
  const out: ClockAsk = { zone, words: w(zone), say: '', offers: [] }, by = zonesOf(c.address);
  if (!same(site, zone)) {
    const third = by?.zones.length === 1 && !same(by.zones[0], site) && !same(by.zones[0], zone) ? [by.zones[0]] : [];
    return { ...out, say: `Bookings are on ${w(zone)}, and the rest of your website is on ${w(site)}. Which one is your business on?`, offers: [...third, zone, site].map(use) };
  }
  if (!by || by.zones.some((z) => same(z, site)) || (c.kept && c.kept === keptKey({ ...c, site }))) return out;
  const offers = [...by.zones.map(use), { zone: site, label: `Keep ${w(site)}`, keep: true as const }];
  return { ...out, offers, say: by.zones.length === 1 ? `${by.place} is on ${w(by.zones[0])}, and your website is set to ${w(site)}.`
    : `${by.place} has two time zones, and your website is set to ${w(site)}. Which one is yours?` };
}

const andList = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] || '');
/** What picking the zone just did, in words. `bookings` holds the zone of each booking still to come, which keeps it; `set`
 *  counts what is set to go out at a moment. Pure. */
export function changedWords(now: string, o: { live: boolean; bookings: string[]; set: { posts: number; updates: number; publishes: number } }): string {
  const w = zoneWords(now), old = o.bookings.filter((z) => z && zoneWords(z) !== w), n = old.length, names = [...new Set(old.map((z) => zoneWords(z)))];
  const many = (k: number, one: string, more = `${one}s`) => (k ? `${k} ${k === 1 ? one : more}` : ''), total = o.set.posts + o.set.updates + o.set.publishes;
  const list = andList([many(o.set.posts, 'post'), many(o.set.updates, 'update'), many(o.set.publishes, 'publish', 'publishes')].filter(Boolean));
  return [`Your business is on ${w} now, and so are new bookings.`,
    o.live ? 'Your live pages change over when you publish.' : '',
    n ? `${many(n, 'booking')} still to come ${n === 1 ? 'was' : 'were'} made on ${andList(names)} and ${n === 1 ? 'keeps' : 'keep'} it. To change ${n === 1 ? 'it' : 'one'}, press Move in Bookings and set its time again.` : '',
    total ? `${list} set for later still ${total === 1 ? 'goes' : 'go'} out at the same moment.` : ''].filter(Boolean).join(' ');
}
