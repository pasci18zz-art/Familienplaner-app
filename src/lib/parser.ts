import type { EventIcon, PersonId, Store, Target } from '../model/types';
import { addDays, mondayOf, pad, parseYmd, ymd } from './dates';
import { parseItems, type ItemDraft } from './shopItem';

/**
 * Regelparser für Sprachbefehle (Deutsch).
 * Liefert nur einen Vorschlag. Gespeichert wird erst nach "Speichern" auf der Bestätigungskarte.
 *
 * Arbeitet auf zwei gleich langen Fassungen des Satzes: `l` (klein, zum Suchen) und `o` (original,
 * damit Titel und Artikel ihre Groß-/Kleinschreibung aus der Spracherkennung behalten).
 */
export type ParseResult =
  | { kind: 'event'; title: string; date: string; endDate?: string; start?: string; end?: string; allDay: boolean; person: Target; icon: EventIcon }
  | { kind: 'shop'; items: ShopDraft[]; storeId: string; unknownStore?: string }
  | { kind: 'todo'; text: string; person: PersonId }
  | { kind: 'note'; text: string }
  | { kind: 'meal'; date: string; text: string }
  | { kind: 'query'; person: Target; date: string }
  | { kind: 'mealQuery'; date: string }
  | { kind: 'unknown'; text: string };

/** Ein Artikel mit Menge, Einheit, Preis und Laden. */
export interface ShopDraft extends ItemDraft {
  storeId: string;
}

export interface ParseContext {
  me: PersonId;
  stores: Store[];
  currentStoreId: string;
  /** Geöffnet aus dem Einkaufszettel: alles Unklare landet auf der Liste. */
  shopContext?: boolean;
  now?: Date;
}

/* ---------------- Text mit zwei Fassungen ---------------- */

const L = '\\p{L}\\d';
/** Regex mit Wortgrenzen, die auch Umlaute richtig behandeln. */
const W = (s: string, flags = '') => new RegExp(`(?<![${L}])(?:${s})(?![${L}])`, `u${flags}`);

export class Txt {
  o: string;
  l: string;
  constructor(s: string) {
    this.o = s;
    this.l = s.toLowerCase();
  }
  /** Ersetzt Treffer in beiden Fassungen. */
  sub(re: RegExp, rep: string | ((m: RegExpExecArray) => string), once = false): RegExpExecArray | null {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let first: RegExpExecArray | null = null;
    let m: RegExpExecArray | null;
    while ((m = g.exec(this.l))) {
      if (!first) first = m;
      const r = typeof rep === 'string' ? rep : rep(m);
      this.o = this.o.slice(0, m.index) + r + this.o.slice(m.index + m[0].length);
      this.l = this.l.slice(0, m.index) + r.toLowerCase() + this.l.slice(m.index + m[0].length);
      g.lastIndex = m.index + Math.max(r.length, 1);
      if (once) break;
    }
    return first;
  }
  /** Entfernt den ersten Treffer und gibt ihn zurück. */
  take(re: RegExp) {
    return this.sub(re, ' ', true);
  }
  has(re: RegExp) {
    return re.test(this.l);
  }
  clean() {
    const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
    this.o = tidy(this.o);
    this.l = tidy(this.l);
  }
}

/* ---------------- Zahlwörter ---------------- */

const CARD: Record<string, number> = {
  zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20,
  einundzwanzig: 21, zweiundzwanzig: 22, dreiundzwanzig: 23, dreißig: 30, vierzig: 40, fünfundvierzig: 45, fünfzig: 50,
};
const ORD_BASE = ['erste', 'zweite', 'dritte', 'vierte', 'fünfte', 'sechste', 'siebte', 'achte', 'neunte', 'zehnte', 'elfte', 'zwölfte',
  'dreizehnte', 'vierzehnte', 'fünfzehnte', 'sechzehnte', 'siebzehnte', 'achtzehnte', 'neunzehnte', 'zwanzigste'];
const ORD: Record<string, number> = {};
ORD_BASE.forEach((w, i) => (ORD[w] = i + 1));
['ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'].forEach((w, i) => (ORD[`${w}undzwanzigste`] = 21 + i));
ORD['dreißigste'] = 30;
ORD['einunddreißigste'] = 31;

function numbersToDigits(t: Txt) {
  t.sub(W(`(${Object.keys(ORD).join('|')})(?:n|r|m|s)?`), (m) => `${ORD[m[1]]}.`);
  t.sub(W(Object.keys(CARD).join('|')), (m) => String(CARD[m[0]]));
  t.sub(W('(um|ab|gegen|bis)\\s+(eins|ein)(?:\\s+uhr)?'), (m) => `${m[1]} 1 uhr`);
  t.sub(W('ein\\s+uhr'), '1 uhr');
}

/* ---------------- Datum ---------------- */

const WDN = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
const MONTHS = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const WD_RE = WDN.join('|');
const MON_RE = `${MONTHS.join('|')}|maerz|jänner|jan|feb|mär|apr|jun|jul|aug|sep|sept|okt|nov|dez`;
const monthIndex = (s: string) => {
  const x = s.replace('maerz', 'märz').replace('jänner', 'januar');
  return MONTHS.findIndex((m) => m.startsWith(x.slice(0, 3)));
};

interface DateHit {
  index: number;
  len: number;
  date: string;
  endDate?: string;
}

function dateMatchers(now: Date): { re: RegExp; fn: (m: RegExpExecArray) => { date: string; endDate?: string } | null }[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const wdAhead = (wd: number, mode: 'plain' | 'next' | 'nextweek' | 'thisweek') => {
    if (mode === 'nextweek') return addDays(mondayOf(today), 7 + ((wd + 6) % 7));
    if (mode === 'thisweek') return addDays(mondayOf(today), (wd + 6) % 7);
    let d = (wd - today.getDay() + 7) % 7;
    if (mode === 'next' && d === 0) d = 7;
    return addDays(today, d);
  };
  const dm = (d: number, m: number, y?: number) => {
    let year = y ?? today.getFullYear();
    if (year < 100) year += 2000;
    let x = new Date(year, m, d);
    if (y === undefined && ymd(x) < ymd(today)) x = new Date(year + 1, m, d);
    return x.getDate() === d ? ymd(x) : null;
  };
  return [
    { re: W('übermorgen'), fn: () => ({ date: ymd(addDays(today, 2)) }) },
    { re: W('morgen'), fn: () => ({ date: ymd(addDays(today, 1)) }) },
    { re: W('heute'), fn: () => ({ date: ymd(today) }) },
    { re: W('in\\s+(\\d+)\\s+tag(?:en)?'), fn: (m) => ({ date: ymd(addDays(today, +m[1])) }) },
    { re: W('in\\s+einer\\s+woche'), fn: () => ({ date: ymd(addDays(today, 7)) }) },
    { re: W('in\\s+(\\d+)\\s+wochen'), fn: (m) => ({ date: ymd(addDays(today, 7 * +m[1])) }) },
    {
      re: W('(?:am\\s+|den\\s+|vom\\s+|zum\\s+)?(\\d{1,2})\\.\\s?(\\d{1,2})\\.?(?:\\s?(\\d{4}|\\d{2})(?!\\s*uhr))?'),
      fn: (m) => {
        const d = dm(+m[1], +m[2] - 1, m[3] ? +m[3] : undefined);
        return d ? { date: d } : null;
      },
    },
    {
      re: W(`(?:am\\s+|den\\s+|vom\\s+|zum\\s+)?(\\d{1,2})\\.?\\s*(${MON_RE})\\.?(?:\\s+(\\d{4}))?`),
      fn: (m) => {
        const d = dm(+m[1], monthIndex(m[2]), m[3] ? +m[3] : undefined);
        return d ? { date: d } : null;
      },
    },
    { re: W(`(?:am\\s+)?(${WD_RE})\\s+(?:in\\s+der\\s+)?nächsten\\s+woche|(?:am\\s+)?(${WD_RE})\\s+nächste\\s+woche|nächste\\s+woche\\s+(?:am\\s+)?(${WD_RE})`),
      fn: (m) => ({ date: ymd(wdAhead(WDN.indexOf(m[1] ?? m[2] ?? m[3]), 'nextweek')) }) },
    { re: W(`(?:am\\s+)?(${WD_RE})\\s+(?:in\\s+)?einer\\s+woche`), fn: (m) => ({ date: ymd(addDays(wdAhead(WDN.indexOf(m[1]), 'plain'), 7)) }) },
    { re: W(`(?:diese\\s+woche\\s+(?:am\\s+)?|am\\s+)?(nächsten|kommenden|diesen)?\\s*(${WD_RE})`),
      fn: (m) => ({ date: ymd(wdAhead(WDN.indexOf(m[2]), m[1] === 'diesen' ? 'plain' : m[1] ? 'next' : 'plain')) }) },
    { re: W('(?:am\\s+|übers\\s+|über\\s+das\\s+)?(?:nächsten\\s+|kommenden\\s+)?wochenende'),
      fn: () => {
        const sa = wdAhead(6, 'plain');
        const start = today.getDay() === 0 ? today : sa;
        return { date: ymd(start), endDate: ymd(today.getDay() === 0 ? today : addDays(sa, 1)) };
      } },
    { re: W('(?:die\\s+)?(?:ganze\\s+)?nächste\\s+woche|kommende\\s+woche'),
      fn: () => ({ date: ymd(addDays(mondayOf(today), 7)), endDate: ymd(addDays(mondayOf(today), 11)) }) },
    { re: W('(?:die\\s+)?(?:ganze\\s+)?diese\\s+woche'),
      fn: () => ({ date: ymd(today), endDate: ymd(addDays(mondayOf(today), 4)) < ymd(today) ? ymd(today) : ymd(addDays(mondayOf(today), 4)) }) },
  ];
}

export function findDates(t: Txt, now: Date): DateHit[] {
  const hits: DateHit[] = [];
  const taken = (i: number, n: number) => hits.some((h) => i < h.index + h.len && h.index < i + n);
  for (const { re, fn } of dateMatchers(now)) {
    const g = new RegExp(re.source, re.flags + 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(t.l))) {
      if (!taken(m.index, m[0].length)) {
        const r = fn(m);
        if (r) hits.push({ index: m.index, len: m[0].length, ...r });
      }
      if (m[0].length === 0) g.lastIndex++;
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

/** Sucht ein Datum (auch "vom X bis Y"), entfernt es aus dem Text. */
function takeDate(t: Txt, now: Date): { date: string | null; endDate?: string } {
  const hits = findDates(t, now);
  if (!hits.length) return { date: null };
  const cut = (from: number, to: number) => {
    t.o = t.o.slice(0, from) + ' '.repeat(to - from) + t.o.slice(to);
    t.l = t.l.slice(0, from) + ' '.repeat(to - from) + t.l.slice(to);
  };
  for (let i = 0; i + 1 < hits.length; i++) {
    const a = hits[i], b = hits[i + 1];
    const between = t.l.slice(a.index + a.len, b.index);
    if (/^\s*(?:bis|-|–)\s*(?:zum\s+|einschließlich\s+)?$/.test(between)) {
      const before = t.l.slice(0, a.index);
      const pre = before.match(/(?:vom|von|ab)\s*$/);
      const from = pre ? a.index - pre[0].length : a.index;
      cut(from, b.index + b.len);
      let end = b.endDate ?? b.date;
      // "von Montag bis Mittwoch" an einem Mittwoch: gemeint ist der nächste Mittwoch
      if (end < a.date) end = ymd(addDays(parseYmd(end), 7));
      return { date: a.date, endDate: end > a.date ? end : undefined };
    }
  }
  const h = hits[0];
  cut(h.index, h.index + h.len);
  return { date: h.date, endDate: h.endDate };
}

/* ---------------- Uhrzeit ---------------- */

function takeTime(t: Txt): { start?: string; end?: string } {
  const fmt = (h: number, m = 0) => `${pad(h)}:${pad(m)}`;
  let dayPart: 'am' | 'pm' | 'night' | null = null;
  const dp = t.take(W('(?:am\\s+)?(morgens|früh|vormittags|am\\s+vormittag|mittags|nachmittags|am\\s+nachmittag|abends|am\\s+abend|nachts|in\\s+der\\s+früh)'));
  if (dp) {
    const w = dp[1];
    dayPart = /morgen|früh|vormittag/.test(w) ? 'am' : /nacht/.test(w) ? 'night' : 'pm';
  }
  const adjust = (h: number) => {
    if (dayPart === 'pm' && h < 12) return h + 12;
    if (dayPart === 'night' && h >= 7 && h < 12) return h + 12;
    if (!dayPart && h >= 1 && h <= 6) return h + 12; // "um 3" heißt fast immer 15 Uhr
    return h;
  };

  let end: string | undefined;
  const e = t.take(W('bis\\s+(?:um\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s*uhr)?(?:\\s+(\\d{2}))?'));
  if (e && +e[1] < 24) end = fmt(adjust(+e[1]), +(e[2] ?? e[3] ?? 0));

  let start: string | undefined;
  const pre = '(?:um\\s+|ab\\s+|gegen\\s+|so\\s+um\\s+)?';
  const rules: [RegExp, (m: RegExpExecArray) => [number, number]][] = [
    [W(`${pre}viertel\\s+nach\\s+(\\d{1,2})`), (m) => [+m[1], 15]],
    [W(`${pre}(?:viertel\\s+vor|dreiviertel)\\s+(\\d{1,2})`), (m) => [+m[1] - 1, 45]],
    [W(`${pre}halb\\s+(\\d{1,2})`), (m) => [+m[1] - 1, 30]],
    [W(`${pre}(\\d{1,2})[:.](\\d{2})(?!\\.)(?:\\s*uhr)?`), (m) => [+m[1], +m[2]]],
    [W(`${pre}(\\d{1,2})\\s*uhr(?:\\s+(\\d{1,2}))?`), (m) => [+m[1], +(m[2] ?? 0)]],
    [W(`(?:um|ab|gegen)\\s+(\\d{1,2})`), (m) => [+m[1], 0]],
  ];
  for (const [re, fn] of rules) {
    const m = t.take(re);
    if (m) {
      const [h, min] = fn(m);
      if (h >= 0 && h < 24 && min < 60) start = fmt(adjust(h), min);
      break;
    }
  }
  if (!start && dayPart && !end) {
    // "heute Abend" ohne Uhrzeit: als ganztägig lassen
  }
  return { start, end };
}

/* ---------------- Personen ---------------- */

const PERSON_WORDS: Record<string, Target | 'me'> = {
  papa: 'papa', vater: 'papa', papi: 'papa', paps: 'papa',
  mama: 'mama', mutter: 'mama', mami: 'mama', mom: 'mama',
  pascal: 'pascal',
  ich: 'me', mich: 'me', mir: 'me',
  alle: 'alle', familie: 'alle', wir: 'alle', uns: 'alle',
};
const PERSON_RE = Object.keys(PERSON_WORDS).join('|');

function resolvePerson(w: string | undefined, me: PersonId): Target | null {
  if (!w) return null;
  const p = PERSON_WORDS[w.toLowerCase()];
  if (!p) return null;
  return p === 'me' ? me : p;
}

/** "für Papa", "für mich", "für alle", "für die Familie" */
function takeFor(t: Txt, me: PersonId): Target | null {
  const m = t.take(W(`für\\s+(?:die\\s+|den\\s+)?(${PERSON_RE})`));
  return m ? resolvePerson(m[1], me) : null;
}

/** Subjekt am Satzanfang: "Papa hat …", "Mama und Papa haben …", "Ich muss …" */
function takeSubject(t: Txt, me: PersonId, verbs: string): Target | null {
  const m = t.take(new RegExp(`^\\s*(${PERSON_RE})(?:\\s+(?:und|&)\\s+(${PERSON_RE}))?\\s+(?:${verbs})(?![${L}])`, 'u'));
  if (!m) return null;
  const a = resolvePerson(m[1], me);
  const b = resolvePerson(m[2], me);
  if (b && b !== a) return 'alle';
  return a;
}

/* ---------------- Geschäfte ---------------- */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
const STORE_ALIASES: Record<string, string[]> = {
  'thomas philipps': ['thomas philipps', 'thomas philips', 'thomas phillips', 'thomas-philipps', 'philipps', 'philips', 'phillips'],
  dm: ['dm', 'd m', 'de em', 'dee em', 'dm markt', 'dm-markt'],
  rossmann: ['rossmann', 'rosmann', 'rossman'],
  lidl: ['lidl', 'lidel', 'liddl', 'lidll'],
  aldi: ['aldi', 'aldi süd', 'aldi nord'],
  edeka: ['edeka', 'edecka'],
  rewe: ['rewe', 'reve'],
  netto: ['netto'],
  norma: ['norma'],
};

function storeAliases(s: Store): string[] {
  const n = s.name.toLowerCase();
  const extra = Object.entries(STORE_ALIASES).find(([k]) => norm(k) === norm(n))?.[1] ?? [];
  return [...new Set([n, ...extra])].sort((a, b) => b.length - a.length);
}

interface StoreMention {
  index: number;
  len: number;
  storeId: string;
}

/** Findet alle Läden im Satz (mit "bei", "vom", "auf die … Liste" usw.). */
function findStores(l: string, stores: Store[]): StoreMention[] {
  const found: StoreMention[] = [];
  const overlaps = (i: number, n: number) => found.some((f) => i < f.index + f.len && f.index < i + n);
  for (const s of stores) {
    for (const a of storeAliases(s)) {
      const pat = a.split(/[\s-]+/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]*');
      const re = new RegExp(
        W(`(?:(?:auf|in|zur|zum|zu|bei|beim|im|vom|von|für|aus\\s+dem|aus\\s+der)\\s+)?(?:der|die|den|dem)?\\s*${pat}(?:[\\s-]*(?:einkaufs)?(?:liste|zettel))?`).source,
        'gu',
      );
      let m: RegExpExecArray | null;
      while ((m = re.exec(l))) {
        // führende Leerzeichen nicht mitzählen
        const lead = m[0].length - m[0].trimStart().length;
        if (!overlaps(m.index + lead, m[0].length - lead)) found.push({ index: m.index + lead, len: m[0].length - lead, storeId: s.id });
      }
    }
  }
  return found.sort((x, y) => x.index - y.index);
}

/** Füllwörter rund um Einkaufs-Befehle entfernen. */
function cleanShopText(o: string): string {
  const t = new Txt(o);
  t.sub(/^\s*(?:bitte\s+)?(?:kauf(?:e|en)?|besorg(?:e|en)?|hol(?:e|en)?|wir\s+brauchen|brauchen\s+wir|ich\s+brauche|brauche|setz(?:e)?|schreib(?:e)?|pack(?:e)?|füg(?:e)?|bring(?:e)?\s+(?:bitte\s+)?mit|bring(?:e)?)(?![\p{L}])/u, ' ');
  t.sub(W('(?:auf|in|zu|zur|zum)\\s+(?:die|den|der|meine|unsere|unserer)?\\s*(?:einkaufs)?(?:liste|zettel)|einkaufsliste|einkaufszettel|liste|zettel'), ' ');
  t.sub(W('hinzufügen|hinzu|dazu|draufsetzen|drauf|setzen|schreiben|packen|kaufen|besorgen|holen|mitbringen|bitte|wir\\s+brauchen|brauchen\\s+wir'), ' ');
  t.clean();
  t.sub(/^(?:und|,)\s+|\s+(?:und|bei|beim|im|vom|von|aus|mit)\s*$|^(?:und|bei|beim|im|vom|von)$/u, ' ');
  t.clean();
  return t.o.replace(/^[\s,;:-]+|[\s,;:-]+$/g, '');
}

export const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export const splitItems = (s: string) =>
  s
    .split(/\s*[,;]\s*|\s+und\s+|\s+sowie\s+|\s*&\s*|\s+plus\s+|\s+außerdem\s+/i)
    .map((x) =>
      x
        .replace(/^(?:noch\s+|bitte\s+|etwas\s+|ein\s+paar\s+|einen\s+|eine\s+|ein\s+|neue[nsr]?\s+|mal\s+)+/i, '')
        .replace(/\s+(?:bitte|noch|mal)$/i, '')
        .replace(/[.!?]+$/, '')
        .trim(),
    )
    .filter((x) => x.length > 0 && !/^(und|oder|auch|noch)$/i.test(x))
    .map(capitalize);

/* ---------------- Aufräumen ---------------- */

const FILLER = [
  'bitte', 'mal', 'noch', 'termin', 'neuer', 'neuen', 'neues', 'einen', 'eine', 'ein', 'am', 'um', 'ab', 'gegen', 'uhr',
  'trag', 'trage', 'eintragen', 'einträgen', 'ein\\s*tragen', 'erstelle', 'erstell', 'erstellen', 'mach', 'mache', 'machen', 'leg', 'lege', 'anlegen', 'an',
  'hat', 'habe', 'hab', 'haben', 'hast', 'ist', 'bin', 'sind', 'muss', 'müssen', 'soll', 'sollte', 'sollen', 'müsste',
  'im\\s+kalender', 'in\\s+den\\s+kalender', 'kalender', 'ein\\s+termin',
];

function cleanTitle(t: Txt) {
  t.sub(W(FILLER.join('|')), ' ');
  t.clean();
  t.sub(/^(?:zum|zur|beim|bei\s+der|bei\s+dem|ins|in\s+die|in\s+den|nach|zu|mit|den|die|der|das)\s+/u, '');
  t.sub(/\s+(?:gehen|fahren|hin|da)$/u, '');
  t.clean();
  t.o = t.o.replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '');
  return capitalize(t.o);
}

/* ---------------- Hauptfunktion ---------------- */

export function parse(raw: string, ctx: ParseContext): ParseResult {
  const now = ctx.now ?? new Date();
  const todayYmd = ymd(now);
  const original = raw.trim().replace(/[!?]+$/, '').replace(/\.$/, '').replace(/\s+/g, ' ');
  if (!original) return { kind: 'unknown', text: '' };

  const t = new Txt(original);
  t.sub(/[„“"]/g, ' ');
  // Höflichkeitsfloskeln am Anfang weg
  t.sub(/^(?:hey\s+|hallo\s+|ok(?:ay)?\s+)?(?:kannst\s+du|könntest\s+du|würdest\s+du|bitte)\s+(?:mal\s+|bitte\s+)*/u, '');
  t.sub(/(\p{L})-(liste|zettel)/gu, (m) => `${m[1]} ${m[2]}`);
  numbersToDigits(t);
  t.clean();
  const l0 = t.l;

  /* 1. Fragen */
  if (/^(?:was|wer|welche[nrs]?)\b/u.test(l0) || /^(?:sag|zeig)\s+mir/u.test(l0)) {
    if (/essen|gericht|kochen|gekocht/u.test(l0)) {
      return { kind: 'mealQuery', date: takeDate(t, now).date ?? todayYmd };
    }
    if (/(?:habe|hab|hat|haben|steht|stehen|ist\s+los|ansteht|gibt|vor|termine?)/u.test(l0)) {
      const pm = l0.match(new RegExp(`(?<![${L}])(${PERSON_RE})(?![${L}])`, 'u'));
      const person = resolvePerson(pm?.[1], ctx.me) ?? ctx.me;
      const d = takeDate(t, now);
      return { kind: 'query', person, date: d.date ?? todayYmd };
    }
  }

  /* 2. Notiz */
  {
    const m = t.l.match(/^(?:notiz|neue\s+notiz|pinnwand|merke?\s+dir|merken|schreib(?:e)?\s+(?:an|auf)\s+die\s+pinnwand|an\s+die\s+pinnwand)\s*[:,]?\s+(.+)$/u);
    if (m) return { kind: 'note', text: capitalize(t.o.slice(t.o.length - m[1].length).trim()) };
    const m2 = t.l.match(/^(.+?)\s+(?:an|auf)\s+die\s+pinnwand(?:\s+(?:schreiben|hängen|setzen))?$/u);
    if (m2) return { kind: 'note', text: capitalize(t.o.slice(0, m2[1].length).replace(/^(?:schreib(?:e)?|häng(?:e)?|setz(?:e)?)\s+/i, '').trim()) };
  }

  /* 3. Essen eintragen */
  if (!/^was\b/u.test(l0) && W('(?:gibt\'?s|gibt\\s+es|essen\\s+wir|wir\\s+essen|kochen\\s+wir|wir\\s+kochen|zum\\s+(?:mittag|abend)?essen|zu\\s+essen)').test(l0) && !W('liste|einkauf').test(l0)) {
    const d = takeDate(t, now);
    t.sub(W('es\\s+gibt|gibt\'?s|gibt\\s+es|essen\\s+wir|wir\\s+essen|kochen\\s+wir|wir\\s+kochen|zum\\s+(?:mittag|abend)?essen|zu\\s+essen|essen|heute|als\\s+essen|es|dann|da'), ' ');
    t.clean();
    const text = capitalize(t.o.replace(/^[\s,:-]+/, ''));
    if (text) return { kind: 'meal', date: d.date ?? todayYmd, text };
  }

  /* 4. Einkauf */
  const hasTime = W('\\d{1,2}\\s*uhr|um\\s+\\d|halb\\s+\\d|viertel\\s+(?:nach|vor)').test(l0) || /\d{1,2}:\d{2}/.test(l0);
  const shopWords = W('(?:einkaufs)?liste|einkaufszettel|zettel');
  const shopVerbs = /^(?:kauf(?:e|en)?|besorg(?:e|en)?|hol(?:e|en)?|wir\s+brauchen|brauchen\s+wir|ich\s+brauche|brauche|setz(?:e)?|schreib(?:e)?|pack(?:e)?|füg(?:e)?)\b/u;
  const allGone = /^(.+?)\s+(?:ist|sind)\s+(?:alle|leer|aus|aufgebraucht)$/u.exec(t.l);
  const storeMentioned = ctx.stores.some((s) => storeAliases(s).some((a) => W(a.split(/[\s-]+/).join('[\\s-]*')).test(l0)));
  if (shopWords.test(l0) || allGone || (!hasTime && (shopVerbs.test(l0) || (storeMentioned && W('bei|beim|im|vom|von|für|zum|zur').test(l0)))) || (ctx.shopContext && !hasTime && !W('termin|aufgabe|notiz').test(l0))) {
    if (allGone) {
      const items = parseItems(t.o.slice(0, allGone[1].length)).map((d) => ({ ...d, storeId: ctx.currentStoreId }));
      return { kind: 'shop', items, storeId: ctx.currentStoreId };
    }
    const mentions = findStores(t.l, ctx.stores);
    const drafts: ShopDraft[] = [];
    let unknownStore: string | undefined;
    if (mentions.length === 0) {
      let text = cleanShopText(t.o);
      const m = text.toLowerCase().match(/(?:^|\s)(?:auf\s+die|bei|beim|im)\s+(\S+)\s*$/u);
      if (m) {
        unknownStore = text.slice(text.length - m[1].length);
        text = text.slice(0, text.length - m[0].length);
      }
      drafts.push(...parseItems(text).map((d) => ({ ...d, storeId: ctx.currentStoreId })));
    } else {
      // Welche Artikel gehören zu welchem Laden?
      // "Milch bei Lidl und Shampoo bei dm" → Artikel stehen VOR dem Laden.
      // "Bei Lidl Milch, bei dm Shampoo"   → Artikel stehen NACH dem Laden.
      const before = cleanShopText(t.o.slice(0, mentions[0].index));
      const following = before === '';
      mentions.forEach((m, i) => {
        const from = following ? m.index + m.len : i === 0 ? 0 : mentions[i - 1].index + mentions[i - 1].len;
        const to = following ? (mentions[i + 1]?.index ?? t.o.length) : m.index;
        const seg = cleanShopText(t.o.slice(from, to));
        drafts.push(...parseItems(seg).map((d) => ({ ...d, storeId: m.storeId })));
      });
      if (!following) {
        const last = mentions[mentions.length - 1];
        const tail = cleanShopText(t.o.slice(last.index + last.len));
        drafts.push(...parseItems(tail).map((d) => ({ ...d, storeId: last.storeId })));
      }
    }
    const items = drafts.filter((d) => d.text);
    if (items.length) {
      return { kind: 'shop', items, storeId: mentions[0]?.storeId ?? ctx.currentStoreId, unknownStore };
    }
  }

  /* 5. Aufgabe */
  {
    const explicit = t.l.match(/^(?:neue\s+)?(?:aufgabe|to-?\s?do|todo)\s*[:,]?\s+(.+)$/u);
    const remind = t.l.match(new RegExp(`^erinnere?\\s+(${PERSON_RE})\\s+(?:daran\\s+|an\\s+)?(.+)$`, 'u'));
    const must = !hasTime && !findDates(new Txt(t.o), now).length
      ? t.l.match(new RegExp(`^(${PERSON_RE})\\s+(?:muss|soll|sollte|müsste|müssen|sollen)\\s+(?:noch\\s+|bitte\\s+|heute\\s+)?(.+)$`, 'u'))
      : null;
    const hit = explicit ?? remind ?? must;
    if (hit) {
      const restLen = hit[hit.length - 1].length;
      const tt = new Txt(t.o.slice(t.o.length - restLen));
      let p = (remind || must ? resolvePerson(hit[1], ctx.me) : null) ?? null;
      p = takeFor(tt, ctx.me) ?? p;
      tt.clean();
      const text = capitalize(tt.o.replace(/\s+(?:erledigen|machen)$/i, (s) => s).trim());
      const person: PersonId = p && p !== 'alle' ? p : ctx.me;
      if (text) return { kind: 'todo', text, person };
    }
  }

  /* 6. Abwesenheit: Urlaub, frei, krank, unterwegs */
  {
    const absRe = W('urlaub|frei|freien\\s+tag|krank|krankgeschrieben|nicht\\s+da|nicht\\s+zu\\s+hause|weg|unterwegs|dienstreise|geschäftsreise|verreist');
    if (absRe.test(t.l) && !hasTime) {
      const tt = new Txt(t.o);
      numbersToDigits(tt);
      const person = takeFor(tt, ctx.me) ?? takeSubject(tt, ctx.me, 'hat|habe|hab|haben|ist|bin|sind|nimmt|nehme|macht|mache') ?? ctx.me;
      const d = takeDate(tt, now);
      const kindM = tt.l.match(absRe);
      const k = kindM?.[0] ?? '';
      const title = /urlaub|verreist/.test(k) ? 'Urlaub' : /frei/.test(k) ? 'Frei' : /reise/.test(k) ? 'Dienstreise' : 'Abwesend';
      const icon: EventIcon = /urlaub|verreist/.test(k) ? 'urlaub' : /reise/.test(k) ? 'arbeit' : 'frei';
      if (d.date || W('hat|habe|hab|ist|bin|haben|sind').test(t.l)) {
        return { kind: 'event', title, date: d.date ?? todayYmd, endDate: d.endDate, allDay: true, person, icon };
      }
    }
  }

  /* 7. Termin */
  const looksLikeEvent =
    W('termin|neuer\\s+termin|trag|eintragen|kalender').test(l0) || hasTime || findDates(new Txt(t.o), now).length > 0;
  if (looksLikeEvent) {
    t.sub(/^(?:bitte\s+)?(?:neuer\s+termin|termin|trag(?:e)?\s+(?:bitte\s+)?(?:einen\s+termin\s+)?ein|erstelle?\s+(?:einen\s+)?termin|leg(?:e)?\s+(?:einen\s+)?termin\s+an)\s*[:,]?\s*/u, ' ');
    let person = takeFor(t, ctx.me);
    const subj = takeSubject(t, ctx.me, 'hat|habe|hab|haben|muss|müssen|soll|sollen|ist|bin|sind|geht|gehe|gehen|fährt|fahre|fahren|darf');
    person = person ?? subj;
    const d = takeDate(t, now);
    const tm = takeTime(t);
    // Termin-Wörter nach Person: "… für Papa" am Ende schon entfernt; "mit Papa" bleibt im Titel
    t.sub(W('(?:ein)?tragen|eintrag(?:en)?|ein$'), ' ');
    const title = cleanTitle(t);
    if (title) {
      const endDate = d.endDate && d.endDate > (d.date ?? todayYmd) ? d.endDate : undefined;
      return {
        kind: 'event',
        title,
        date: d.date ?? todayYmd,
        endDate: tm.start ? undefined : endDate,
        start: tm.start,
        end: tm.end,
        allDay: !tm.start,
        person: person ?? ctx.me,
        icon: guessIcon(title),
      };
    }
  }

  return { kind: 'unknown', text: original };
}

/** Wählt aus mehreren Erkennungs-Vorschlägen den ersten, der verstanden wird. */
export function parseBest(alternatives: string[], ctx: ParseContext): { text: string; result: ParseResult } {
  const list = alternatives.map((a) => a.trim()).filter(Boolean);
  const score = (r: ParseResult) => (r.kind === 'unknown' ? 0 : r.kind === 'shop' && r.unknownStore ? 1 : 2);
  let best: { text: string; result: ParseResult } | null = null;
  for (const a of list) {
    const r = parse(a, ctx);
    if (!best || score(r) > score(best.result)) best = { text: a, result: r };
    if (score(r) === 2) break;
  }
  if (best) return best;
  return { text: '', result: { kind: 'unknown', text: '' } };
}

export function guessIcon(t: string): EventIcon {
  const x = t.toLowerCase();
  if (/arzt|zahn|praxis|physio|kranken|impf|klinik|therap|orthop|optiker|apotheke/.test(x)) return 'arzt';
  if (/urlaub|reise|flug|flughafen|hotel/.test(x)) return 'urlaub';
  if (/geburtstag|feier|party|hochzeit|jubiläum/.test(x)) return 'cake';
  if (/schule|klausur|arbeit schreiben|test|eltern|lehrer|zeugnis|nachhilfe|uni/.test(x)) return 'schule';
  if (/training|sport|fußball|yoga|schwimm|fitness|turnen|tennis|handball|lauf/.test(x)) return 'sport';
  if (/arbeit|büro|meeting|besprechung|dienst|schicht/.test(x)) return 'arbeit';
  if (/auto|werkstatt|tüv|reifen|inspektion|waschanlage/.test(x)) return 'auto';
  if (/frei|ferien/.test(x)) return 'frei';
  return 'termin';
}

export const VOICE_EXAMPLES = [
  'Milch und Eier auf die Lidl-Liste',
  'Papa hat morgen um 15 Uhr Zahnarzt',
  'Mama hat Montag Urlaub',
  'Pascal muss den Müll rausbringen',
  'Heute gibt es Spaghetti',
  'Notiz Schlüssel liegt bei Oma',
  'Was habe ich morgen?',
];
