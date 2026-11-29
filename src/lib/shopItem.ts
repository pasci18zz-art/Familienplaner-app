/**
 * Einkaufsartikel auswerten: was, wie viel, welche Einheit, welcher Preis.
 * Wird von der Spracheingabe und vom Eintippen im Einkaufszettel benutzt.
 *
 * Preis = Preis für die ganze Zeile ("6 Eier für 2 Euro" = 2 € zusammen).
 * Mit "je", "pro Stück", "à" oder "das Stück" ist es der Stückpreis, dann wird mit der Menge multipliziert.
 */

export interface ItemDraft {
  text: string;
  qty?: number;
  unit?: string;
  /** Euro für die ganze Zeile */
  price?: number;
}

const L = '\\p{L}\\d';
const W = (s: string, flags = '') => new RegExp(`(?<![${L}])(?:${s})(?![${L}])`, `u${flags}`);

/** Einheit → [Einzahl, Mehrzahl] */
export const UNITS: Record<string, [string, string]> = {
  stück: ['Stück', 'Stück'],
  packung: ['Packung', 'Packungen'],
  flasche: ['Flasche', 'Flaschen'],
  l: ['l', 'l'],
  ml: ['ml', 'ml'],
  kg: ['kg', 'kg'],
  g: ['g', 'g'],
  dose: ['Dose', 'Dosen'],
  becher: ['Becher', 'Becher'],
  glas: ['Glas', 'Gläser'],
  tüte: ['Tüte', 'Tüten'],
  beutel: ['Beutel', 'Beutel'],
  netz: ['Netz', 'Netze'],
  bund: ['Bund', 'Bund'],
  rolle: ['Rolle', 'Rollen'],
  kasten: ['Kasten', 'Kästen'],
  tafel: ['Tafel', 'Tafeln'],
  tube: ['Tube', 'Tuben'],
  schale: ['Schale', 'Schalen'],
  karton: ['Karton', 'Kartons'],
  sack: ['Sack', 'Säcke'],
  laib: ['Laib', 'Laibe'],
  stange: ['Stange', 'Stangen'],
  kopf: ['Kopf', 'Köpfe'],
  scheibe: ['Scheibe', 'Scheiben'],
};
const MEASURE = new Set(['l', 'ml', 'kg', 'g']);

const UNIT_WORDS: [string, string][] = [
  ['stück|stk', 'stück'],
  ['packungen|packung|päckchen|packs|pack|pakete|paket|pkg|pckg', 'packung'],
  ['flaschen|flasche', 'flasche'],
  ['milliliter|ml', 'ml'],
  ['liter|l', 'l'],
  ['kilogramm|kilo|kg', 'kg'],
  ['gramm|gr|g', 'g'],
  ['dosen|dose', 'dose'],
  ['becher', 'becher'],
  ['gläser|glas', 'glas'],
  ['tüten|tüte', 'tüte'],
  ['beutel', 'beutel'],
  ['netze|netz', 'netz'],
  ['bund|bündel', 'bund'],
  ['rollen|rolle', 'rolle'],
  ['kästen|kasten|kisten|kiste', 'kasten'],
  ['tafeln|tafel', 'tafel'],
  ['tuben|tube', 'tube'],
  ['schalen|schale', 'schale'],
  ['kartons|karton', 'karton'],
  ['säcke|sack', 'sack'],
  ['laibe|laib', 'laib'],
  ['stangen|stange', 'stange'],
  ['köpfe|kopf', 'kopf'],
  ['scheiben|scheibe', 'scheibe'],
];
const UNIT_RE = UNIT_WORDS.map(([w]) => w).join('|');
const unitKey = (w: string) => UNIT_WORDS.find(([re]) => new RegExp(`^(?:${re})$`, 'u').test(w.toLowerCase()))?.[1];

const WORD_NUM: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einem: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  elf: 11, zwölf: 12, dutzend: 12, halbe: 0.5, halbes: 0.5, halben: 0.5, halber: 0.5,
};
const NUM = `\\d+(?:[.,]\\d+)?|${Object.keys(WORD_NUM).join('|')}`;
const toNum = (s: string) => (s in WORD_NUM ? WORD_NUM[s] : parseFloat(s.replace(',', '.')));

export const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Sucht einen Preis im Text, entfernt ihn und gibt ihn zurück. */
function takePrice(s: string): { rest: string; price?: number; each: boolean; total: boolean } {
  let rest = s;
  let price: number | undefined;
  let each = false;
  let total = false;
  const cut = (m: RegExpExecArray) => {
    rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
  };
  const pre = '(?:(?:für|zu|à|a|je|kostet|kosten|preis|so\\s+um|um\\s+die|ca\\.?|circa|etwa)\\s+)*';
  const tries: [RegExp, (m: RegExpExecArray) => number][] = [
    // 1,99 € / 1,99 Euro / 1.99€
    [W(`${pre}(\\d+)[,.](\\d{1,2})\\s*(?:€|euro|eur)`, 'i'), (m) => +m[1] + +m[2].padEnd(2, '0') / 100],
    // € 1,99
    [W(`${pre}€\\s*(\\d+)(?:[,.](\\d{1,2}))?`, 'i'), (m) => +m[1] + +(m[2] ?? '0').padEnd(2, '0') / 100],
    // 2 Euro 50 / einen Euro 29 / 3 €
    [W(`${pre}(\\d+|einen|ein|eins)\\s*(?:€|euro|eur)(?:\\s+(\\d{1,2})(?!\\s*(?:${UNIT_RE}|x|mal)(?![${L}])))?`, 'i'), (m) => toNum(m[1].toLowerCase()) + +(m[2] ?? '0').padEnd(2, '0') / 100],
    // 99 Cent
    [W(`${pre}(\\d+)\\s*(?:cent|ct|cents)`, 'i'), (m) => +m[1] / 100],
    // "für 1,29" ohne Währung
    [W(`(?:für|zu|à|je|kostet|kosten)\\s+(?:je\\s+)?(\\d+)[,.](\\d{1,2})`, 'i'), (m) => +m[1] + +m[2].padEnd(2, '0') / 100],
    // am Ende "Milch 1,29"
    [/(?:^|\s)(\d+),(\d{2})\s*$/u, (m) => +m[1] + +m[2] / 100],
  ];
  for (const [re, fn] of tries) {
    const m = re.exec(rest);
    if (m) {
      price = round2(fn(m));
      each = /(?:^|\s)(?:je|à|a)\s/i.test(m[0]);
      cut(m);
      break;
    }
  }
  if (price !== undefined) {
    const e = W('je|pro\\s+stück|das\\s+stück|pro\\s+packung|jeweils|pro\\s+flasche', 'i').exec(rest);
    if (e) {
      each = true;
      rest = rest.slice(0, e.index) + ' ' + rest.slice(e.index + e[0].length);
    }
    const t = W('zusammen|insgesamt|alles\\s+zusammen', 'i').exec(rest);
    if (t) {
      total = true;
      rest = rest.slice(0, t.index) + ' ' + rest.slice(t.index + t[0].length);
    }
  }
  return { rest, price, each, total };
}

/** "2 Packungen Milch für 1,29 Euro" → { text: 'Milch', qty: 2, unit: 'packung', price: 1.29 } */
export function parseItemText(raw: string): ItemDraft {
  let s = ` ${raw.trim()} `;
  // "zweimal", "3x", "drei mal"
  s = s.replace(new RegExp(`(?<![${L}])(ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn)mal(?![${L}])`, 'giu'), (_, w: string) => `${WORD_NUM[w.toLowerCase()]} mal`);

  const pr = takePrice(s);
  s = pr.rest;
  // Füllwörter vor der Menge: "noch 2 Packungen", "bitte 3"
  s = s.replace(/^\s*(?:(?:noch|bitte|mal|auch|so|etwa|ungefähr|circa|ca\.)\s+)+/iu, ' ');

  let qty: number | undefined;
  let unit: string | undefined;

  // Menge + Einheit am Anfang: "2 Packungen", "500 g", "ein Kasten", "3 x", "2 mal"
  const lead = new RegExp(`^\\s*(${NUM})\\s*(?:(x|×|mal)\\s+)?(?:(${UNIT_RE})\\.?(?![${L}])\\s*)?(?:(?:von|vom)\\s+)?`, 'iu').exec(s);
  if (lead && (lead[2] || lead[3] || /\d/.test(lead[1]) || /^(?:ein|eine|einen|eins|halbe[snr]?|dutzend)$/i.test(lead[1]))) {
    const rest = s.slice(lead[0].length);
    if (rest.trim()) {
      qty = toNum(lead[1].toLowerCase());
      if (lead[3]) unit = unitKey(lead[3]);
      s = rest;
    }
  }
  // Menge am Ende: "Eier 10 Stück", "Milch 2 mal", "Milch x2"
  if (qty === undefined) {
    const tail = new RegExp(`\\s(?:x\\s*)?(\\d+(?:[.,]\\d+)?)\\s*(x|×|mal|${UNIT_RE})?\\.?\\s*$`, 'iu').exec(s);
    if (tail && s.slice(0, tail.index).trim()) {
      qty = toNum(tail[1]);
      if (tail[2] && !/^(x|×|mal)$/i.test(tail[2])) unit = unitKey(tail[2]);
      s = s.slice(0, tail.index);
    }
  }

  const text = capitalize(
    s
      .replace(/^\s*(?:noch|bitte|etwas|ein\s+paar|neue[nsr]?|mal|von|vom|und)\s+/i, ' ')
      .replace(/\s+(?:bitte|noch|mal|kaufen|mitbringen|holen)\s*$/i, ' ')
      .replace(/[.!?,;:]+\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );

  let price = pr.price;
  if (price !== undefined && pr.each && !pr.total && qty && qty > 1 && !(unit && MEASURE.has(unit))) price = round2(price * qty);

  const d: ItemDraft = { text };
  if (qty !== undefined && (qty !== 1 || unit)) d.qty = qty;
  if (unit) d.unit = unit;
  if (price !== undefined) d.price = price;
  return d;
}

/** Teilt "Milch, 2 Eier und Butter für 1,99" in einzelne Artikel (ohne Preise mit Komma zu zerschneiden). */
export function splitItemTexts(s: string): string[] {
  return s
    .split(/\s*(?:(?<!\d),|,(?!\d)|;)\s*|\s+und\s+|\s+sowie\s+|\s*&\s*|\s+plus\s+|\s+außerdem\s+/i)
    .map((x) => x.trim())
    .filter((x) => x.length > 0 && !/^(und|oder|auch|noch|bitte)$/i.test(x));
}

export function parseItems(s: string): ItemDraft[] {
  return splitItemTexts(s).map(parseItemText).filter((d) => d.text);
}

/* ---------- Anzeige ---------- */

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

export const formatPrice = (n: number) => eur.format(n);

/** "2 Packungen", "500 g", "3×" oder "" */
export function formatQty(qty?: number, unit?: string): string {
  if (qty === undefined && !unit) return '';
  const q = qty ?? 1;
  if (unit && UNITS[unit]) {
    const [one, many] = UNITS[unit];
    return `${nf.format(q)} ${q === 1 ? one : many}`;
  }
  return q === 1 ? '' : `${nf.format(q)}×`;
}

export function describeItem(d: ItemDraft): string {
  const q = formatQty(d.qty, d.unit);
  return `${q ? q + ' ' : ''}${d.text}${d.price !== undefined ? ` · ${formatPrice(d.price)}` : ''}`;
}
