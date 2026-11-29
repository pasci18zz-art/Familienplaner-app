import { describe, expect, it } from 'vitest';
import { parse, parseBest, type ParseContext } from '../src/lib/parser';
import type { Store } from '../src/model/types';

const STORES: Store[] = ['Norma', 'Aldi', 'Thomas Philipps', 'Edeka', 'Rewe', 'dm', 'Lidl', 'Netto', 'Rossmann'].map((name, i) => ({
  id: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  order: i,
  ownerId: 'papa',
  updatedAt: 0,
}));

// Mittwoch, 25.11.2026, 10 Uhr
const ctx: ParseContext = { me: 'pascal', stores: STORES, currentStoreId: 'aldi', now: new Date(2026, 10, 25, 10, 0) };
const p = (s: string, extra: Partial<ParseContext> = {}) => parse(s, { ...ctx, ...extra });

describe('Termine', () => {
  it.each([
    ['Termin morgen 15 Uhr Zahnarzt für Papa', { title: 'Zahnarzt', date: '2026-11-26', start: '15:00', person: 'papa', icon: 'arzt' }],
    ['Papa hat morgen um 15 Uhr Zahnarzt', { title: 'Zahnarzt', date: '2026-11-26', start: '15:00', person: 'papa' }],
    ['Mama muss Montag um 9 zum Arzt', { title: 'Arzt', date: '2026-11-30', start: '09:00', person: 'mama' }],
    ['Elternabend am 3. Dezember um 19:30 für alle', { title: 'Elternabend', date: '2026-12-03', start: '19:30', person: 'alle' }],
    ['Elternabend am dritten Dezember um halb acht abends für alle', { title: 'Elternabend', date: '2026-12-03', start: '19:30', person: 'alle' }],
    ['Ich habe am Freitag um 10 Uhr Friseur', { title: 'Friseur', date: '2026-11-27', start: '10:00', person: 'pascal' }],
    ['Fußballtraining Donnerstag 17 Uhr', { title: 'Fußballtraining', date: '2026-11-26', start: '17:00', person: 'pascal', icon: 'sport' }],
    ['Trag ein: Kaffee bei Oma am Sonntag um 3', { title: 'Kaffee bei Oma', date: '2026-11-29', start: '15:00' }],
    ['Übermorgen um viertel nach vier Klavierstunde', { title: 'Klavierstunde', date: '2026-11-27', start: '16:15' }],
    ['Nächste Woche Dienstag Werkstatt um 8', { title: 'Werkstatt', date: '2026-12-01', start: '08:00', icon: 'auto' }],
    ['Am 24.12. Bescherung um 17 Uhr für alle', { title: 'Bescherung', date: '2026-12-24', start: '17:00', person: 'alle' }],
    ['Termin am Montag Physiotherapie um 14:30 bis 15:30 für Mama', { title: 'Physiotherapie', date: '2026-11-30', start: '14:30', end: '15:30', person: 'mama' }],
    ['Papa und Mama haben Samstag um 19 Uhr Theater', { title: 'Theater', date: '2026-11-28', start: '19:00', person: 'alle' }],
    ['Geburtstag Tante Ute am 2. Dezember', { title: 'Geburtstag Tante Ute', date: '2026-12-02', allDay: true, icon: 'cake' }],
    ['heute um 18 Uhr Training', { title: 'Training', date: '2026-11-25', start: '18:00' }],
    ['Zahnarzt morgen früh um 8', { title: 'Zahnarzt', date: '2026-11-26', start: '08:00' }],
    ['Termin morgen 15:00 Uhr Zahnarzt', { title: 'Zahnarzt', start: '15:00' }],
    ['Termin für Papa morgen um 15 Uhr beim Zahnarzt', { title: 'Zahnarzt', start: '15:00', person: 'papa' }],
    ['Pascal hat am Montag Mathe Klausur', { title: 'Mathe Klausur', date: '2026-11-30', allDay: true, person: 'pascal', icon: 'schule' }],
    ['Morgen um 10 Uhr Elterngespräch in der Schule', { title: 'Elterngespräch in der Schule', start: '10:00' }],
    ['Kannst du bitte für Mama am Donnerstag um 8 Uhr Friseur eintragen', { title: 'Friseur', date: '2026-11-26', start: '08:00', person: 'mama' }],
  ])('%s', (s, want) => {
    const r = p(s);
    expect(r.kind).toBe('event');
    expect(r).toMatchObject(want);
  });
});

describe('Urlaub und frei', () => {
  it.each([
    ['Mama hat Montag Urlaub', { title: 'Urlaub', date: '2026-11-30', allDay: true, person: 'mama', icon: 'urlaub' }],
    ['Pascal hat von Montag bis Mittwoch frei', { title: 'Frei', date: '2026-11-30', endDate: '2026-12-02', person: 'pascal' }],
    ['Papa hat vom 21.12. bis 2.1. Urlaub', { title: 'Urlaub', date: '2026-12-21', endDate: '2027-01-02', person: 'papa' }],
    ['Papa hat nächste Woche Urlaub', { title: 'Urlaub', date: '2026-11-30', endDate: '2026-12-04', person: 'papa' }],
    ['Ich bin morgen krank', { title: 'Abwesend', date: '2026-11-26', person: 'pascal' }],
    ['Mama ist am Wochenende unterwegs', { title: 'Abwesend', date: '2026-11-28', endDate: '2026-11-29', person: 'mama' }],
  ])('%s', (s, want) => {
    const r = p(s);
    expect(r.kind).toBe('event');
    expect(r).toMatchObject(want);
  });
});

describe('Einkauf', () => {
  it.each([
    ['Milch und Eier auf die Lidl-Liste', ['Milch', 'Eier'], 'lidl'],
    ['Milch und Eier auf die Lidl Liste', ['Milch', 'Eier'], 'lidl'],
    ['Setz Brot, Käse und Butter auf die Liste von Aldi', ['Brot', 'Käse', 'Butter'], 'aldi'],
    ['Kauf bei Rewe Apfelsaft', ['Apfelsaft'], 'rewe'],
    ['Wir brauchen Zahnpasta vom dm', ['Zahnpasta'], 'dm'],
    ['Batterien auf die Philips Liste', ['Batterien'], 'thomas-philipps'],
    ['Schreib Toilettenpapier auf den Einkaufszettel', ['Toilettenpapier'], 'aldi'],
    ['Milch ist alle', ['Milch'], 'aldi'],
    ['Füge Bananen zur Edeka Liste hinzu', ['Bananen'], 'edeka'],
    ['Besorg noch 2 Packungen Kaffee bei Lidl', ['2 Packungen Kaffee'], 'lidl'],
    ['Wir brauchen zwei Liter Milch', ['2 Liter Milch'], 'aldi'],
    ['Duschgel und Shampoo für Rossmann', ['Duschgel', 'Shampoo'], 'rossmann'],
    ['Kannst du Milch auf die Einkaufsliste setzen', ['Milch'], 'aldi'],
    ['Schreib Mehl und Zucker auf die Netto Liste', ['Mehl', 'Zucker'], 'netto'],
  ])('%s', (s, items, store) => {
    const r = p(s);
    expect(r.kind).toBe('shop');
    if (r.kind === 'shop') {
      expect(r.items).toEqual(items);
      expect(r.storeId).toBe(store);
    }
  });

  it('im Einkaufszettel geöffnet: einfache Aufzählung', () => {
    const r = p('Milch Eier und Brot', { shopContext: true, currentStoreId: 'netto' });
    expect(r).toMatchObject({ kind: 'shop', storeId: 'netto' });
  });

  it('unbekanntes Geschäft wird gemeldet', () => {
    const r = p('Nudeln auf die Penny Liste');
    expect(r).toMatchObject({ kind: 'shop', items: ['Nudeln'], unknownStore: 'Penny' });
  });
});

describe('Aufgaben', () => {
  it.each([
    ['Aufgabe Müll rausbringen für Pascal', { text: 'Müll rausbringen', person: 'pascal' }],
    ['Pascal muss den Müll rausbringen', { text: 'Den Müll rausbringen', person: 'pascal' }],
    ['Papa soll noch die Winterreifen aufziehen', { text: 'Die Winterreifen aufziehen', person: 'papa' }],
    ['Erinnere Mama an das Geschenk für Ute', { text: 'Das Geschenk für Ute', person: 'mama' }],
    ['To-do Fenster putzen', { text: 'Fenster putzen', person: 'pascal' }],
  ])('%s', (s, want) => {
    const r = p(s);
    expect(r.kind).toBe('todo');
    expect(r).toMatchObject(want);
  });
});

describe('Notizen', () => {
  it.each([
    ['Notiz Schlüssel liegt bei Oma', 'Schlüssel liegt bei Oma'],
    ['Merk dir: WLAN-Passwort steht auf dem Router', 'WLAN-Passwort steht auf dem Router'],
    ['Schreib an die Pinnwand Handwerker kommt Donnerstag', 'Handwerker kommt Donnerstag'],
  ])('%s', (s, text) => {
    expect(p(s)).toMatchObject({ kind: 'note', text });
  });
});

describe('Essen', () => {
  it.each([
    ['Heute gibt es Spaghetti', { date: '2026-11-25', text: 'Spaghetti' }],
    ['Morgen gibt es Pizza', { date: '2026-11-26', text: 'Pizza' }],
    ['Am Freitag essen wir Fisch', { date: '2026-11-27', text: 'Fisch' }],
    ["Zum Essen gibt's morgen Gemüsesuppe", { date: '2026-11-26', text: 'Gemüsesuppe' }],
  ])('%s', (s, want) => {
    expect(p(s)).toMatchObject({ kind: 'meal', ...want });
  });
});

describe('Fragen', () => {
  it.each([
    ['Was habe ich morgen?', { kind: 'query', person: 'pascal', date: '2026-11-26' }],
    ['Was hat Papa am Freitag?', { kind: 'query', person: 'papa', date: '2026-11-27' }],
    ['Was steht heute an', { kind: 'query', person: 'pascal', date: '2026-11-25' }],
    ['Was haben wir am Samstag vor', { kind: 'query', person: 'alle', date: '2026-11-28' }],
    ['Was gibt es heute zu essen?', { kind: 'mealQuery', date: '2026-11-25' }],
    ["Was gibt's morgen zum Essen", { kind: 'mealQuery', date: '2026-11-26' }],
  ])('%s', (s, want) => {
    expect(p(s)).toMatchObject(want);
  });
});

describe('Unklares', () => {
  it('liefert unknown mit Text', () => {
    expect(p('Hallo wie geht es dir')).toMatchObject({ kind: 'unknown' });
  });
  it('parseBest nimmt die erste verständliche Variante', () => {
    const r = parseBest(['Milch und hier auf die liebe Liste', 'Milch und Eier auf die Lidl Liste'], ctx);
    expect(r.result).toMatchObject({ kind: 'shop', storeId: 'lidl' });
  });
});
