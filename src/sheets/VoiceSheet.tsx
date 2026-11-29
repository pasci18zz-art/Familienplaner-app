import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { EventIcon, Target } from '../model/types';
import { PEOPLE, PERSON, TARGETS } from '../model/persons';
import { newId, repo, setDevice, useDevice, useList } from '../data';
import { eventsOn, isHidden } from '../lib/events';
import { longDate, todayStr } from '../lib/dates';
import { VOICE_EXAMPLES, capitalize, guessIcon, parseBest, type ParseResult } from '../lib/parser';
import { UNITS, parseItems } from '../lib/shopItem';
import { listen, speechSupported, SpeechError, type Listening } from '../lib/speech';
import { useApp } from '../components/AppContext';
import { Icon } from '../components/Icon';
import { PersonRadios, SheetHead } from '../components/Bits';
import { useSortedStores } from '../views/Listen';

type Phase = 'listening' | 'processing' | 'result' | 'error' | 'typing';

const BARS = 22;

/**
 * Sprachbefehl: Tippen auf das Mikrofon startet sofort die Aufnahme.
 * Danach erscheint immer eine Bestätigungskarte. Gespeichert wird erst nach "Speichern".
 */
export function VoiceSheet({ mode, storeId }: { mode?: 'shop' | 'note'; storeId?: string }) {
  const { me } = useApp();
  const stores = useSortedStores();
  const dev = useDevice();
  const supported = speechSupported();
  const [phase, setPhase] = useState<Phase>(supported ? 'listening' : 'typing');
  const [partial, setPartial] = useState('');
  const [heard, setHeard] = useState('');
  const [res, setRes] = useState<ParseResult | null>(null);
  const [error, setError] = useState<SpeechError | null>(null);
  const [typed, setTyped] = useState('');
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const session = useRef<Listening | null>(null);
  const alive = useRef(true);

  const currentStore = storeId ?? dev.lastStore ?? stores[0]?.id ?? '';

  const interpret = useCallback(
    (alternatives: string[]) => {
      if (mode === 'note') {
        const text = capitalize(alternatives[0] ?? '');
        setHeard(text);
        setRes({ kind: 'note', text });
        setPhase('result');
        return;
      }
      const best = parseBest(alternatives, { me, stores, currentStoreId: currentStore, shopContext: mode === 'shop' });
      setHeard(best.text);
      setRes(best.result);
      setPhase('result');
    },
    [me, stores, currentStore, mode],
  );

  const start = useCallback(() => {
    session.current?.cancel();
    setError(null);
    setRes(null);
    setPartial('');
    setLevels(Array(BARS).fill(0));
    setPhase('listening');
    const s = listen({
      onPartial: (t) => alive.current && setPartial(t),
      onLevel: (v) => alive.current && setLevels((l) => [...l.slice(1), v]),
      onState: (st) => alive.current && st === 'processing' && setPhase('processing'),
    });
    session.current = s;
    s.result
      .then((alts) => {
        if (!alive.current || session.current !== s) return;
        interpret(alts);
      })
      .catch((e: unknown) => {
        if (!alive.current || session.current !== s) return;
        setError(e instanceof SpeechError ? e : new SpeechError('other', 'Die Spracherkennung hat nicht geklappt.'));
        setPhase('error');
      });
  }, [interpret]);

  useEffect(() => {
    alive.current = true;
    if (supported) start();
    return () => {
      alive.current = false;
      session.current?.cancel();
    };
    // nur beim Öffnen
  }, []);

  const runTyped = (e?: FormEvent) => {
    e?.preventDefault();
    const v = typed.trim();
    if (v) interpret([v]);
  };

  const level = levels[levels.length - 1] ?? 0;

  return (
    <>
      <SheetHead title={mode === 'shop' ? 'Auf die Einkaufsliste' : mode === 'note' ? 'Notiz sprechen' : 'Sprachbefehl'} />
      <div className="voice">
        {(phase === 'listening' || phase === 'processing') && (
          <div className="voice-stage">
            <button
              className={`orbmic${phase === 'processing' ? ' busy' : ''}`}
              onClick={() => session.current?.stop()}
              aria-label="Aufnahme beenden"
            >
              <span className="halo b" style={{ transform: `scale(${1 + level * 0.35})` }} />
              <span className="halo" style={{ transform: `scale(${1 + level * 0.22})` }} />
              <span className="core" style={{ transform: `scale(${1 + level * 0.06})` }}><Icon name="mic" /></span>
            </button>
            <div className="wave" aria-hidden="true">
              {levels.map((v, i) => <i key={i} style={{ height: `${8 + v * 36}px` }} />)}
            </div>
            <div className={`live${partial ? '' : ' dim'}`} aria-live="polite">
              {partial || (phase === 'processing' ? 'Einen Moment …' : 'Ich höre zu …')}
            </div>
            {!partial && phase === 'listening' && (
              <div className="muted small" style={{ textAlign: 'center' }}>
                {mode === 'shop' ? 'z. B. „Milch, Eier und Brot“' : mode === 'note' ? 'Sag einfach, was auf die Pinnwand soll.' : 'z. B. „Papa hat morgen um 15 Uhr Zahnarzt“'}
              </div>
            )}
            <div className="actions" style={{ width: '100%' }}>
              <button className="btn" onClick={() => { session.current?.cancel(); setPhase('typing'); }}>
                <Icon name="pencil" size="s" />Tippen
              </button>
              <button className="btn primary" onClick={() => session.current?.stop()} disabled={phase === 'processing'}>
                <Icon name="check" size="s" />Fertig
              </button>
            </div>
          </div>
        )}

        {phase === 'error' && error && (
          <div className="card confirm">
            <div className="kind"><span className="ic tint-coral"><Icon name="info" /></span>{error.message}</div>
            {error.kind === 'permission' && (
              <div className="muted small">Erlauben unter: Einstellungen → Apps → Familienplaner → Berechtigungen → Mikrofon.</div>
            )}
            {error.kind === 'unavailable' && (
              <div className="muted small">Tipp: In den Android-Einstellungen unter „Spracheingabe“ die Google-Spracherkennung aktivieren. Bis dahin kannst du tippen.</div>
            )}
            <div className="actions">
              <button className="btn" onClick={() => setPhase('typing')}><Icon name="pencil" size="s" />Tippen</button>
              {error.kind !== 'unavailable' && <button className="btn primary" onClick={start}><Icon name="mic" size="s" />Nochmal</button>}
            </div>
          </div>
        )}

        {phase === 'typing' && (
          <>
            <form className="addrow" style={{ margin: 0 }} onSubmit={runTyped}>
              <input
                id="v-input"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={mode === 'shop' ? 'z. B. Milch, Eier und Brot' : 'z. B. Papa hat morgen um 15 Uhr Zahnarzt'}
                autoComplete="off"
                autoFocus
                enterKeyHint="go"
                aria-label="Befehl"
              />
              <button className="btn primary" type="submit">Los</button>
            </form>
            {supported && (
              <button className="btn" onClick={start}><Icon name="mic" size="s" />Lieber sprechen</button>
            )}
            {!mode && (
              <>
                <div className="label">Beispiele</div>
                <div className="examples">
                  {VOICE_EXAMPLES.map((x) => <button key={x} onClick={() => interpret([x])}>{x}</button>)}
                </div>
              </>
            )}
          </>
        )}

        {phase === 'result' && res && (
          <>
            <div className="heard">
              <span className="q">„{heard}“</span>
              {supported && (
                <button className="iconbtn" onClick={start} aria-label="Nochmal sprechen"><Icon name="mic" size="s" /></button>
              )}
              <button className="iconbtn" onClick={() => { setTyped(heard); setPhase('typing'); }} aria-label="Text bearbeiten"><Icon name="pencil" size="s" /></button>
            </div>
            <ResultCard key={heard + res.kind} res={res} heard={heard} onRetry={supported ? start : () => setPhase('typing')} onAssign={setRes} currentStore={currentStore} />
          </>
        )}
      </div>
    </>
  );
}

/* ---------- Bestätigungskarten ---------- */

function ResultCard({
  res,
  heard,
  onRetry,
  onAssign,
  currentStore,
}: {
  res: ParseResult;
  heard: string;
  onRetry: () => void;
  onAssign: (r: ParseResult) => void;
  currentStore: string;
}) {
  const { me, closeSheet, toast } = useApp();
  const events = useList('events');
  const meals = useList('meals');

  const actions = (
    <div className="actions">
      <button type="button" className="btn" onClick={closeSheet}>Verwerfen</button>
      <button className="btn primary" type="submit"><Icon name="check" size="s" />Speichern</button>
    </div>
  );
  const done = (msg: string) => {
    closeSheet();
    toast(msg);
  };

  switch (res.kind) {
    case 'event':
      return <EventConfirm res={res} actions={actions} onSaved={() => done('Termin gespeichert')} />;
    case 'shop':
      return <ShopConfirm res={res} actions={actions} onSaved={(n) => (n ? done(n === 1 ? 'Auf die Liste gesetzt' : `${n} Artikel auf die Liste gesetzt`) : closeSheet())} />;
    case 'todo':
      return <TodoConfirm res={res} actions={actions} onSaved={() => done('Aufgabe gespeichert')} />;
    case 'note':
      return (
        <TextConfirm
          icon="pin" tint="tint-coral" title="Auf die Pinnwand?" text={res.text} actions={actions}
          onSave={(t) => {
            void repo.put('notes', { id: newId(), text: t, createdAt: todayStr(), ownerId: me, updatedAt: 0 });
            done('Notiz angepinnt');
          }}
        />
      );
    case 'meal':
      return <MealConfirm res={res} actions={actions} onSaved={() => done('Essen eingetragen')} />;
    case 'mealQuery':
      return (
        <div className="card confirm">
          <div className="kind"><span className="ic tint-amber"><Icon name="essen" /></span>{longDate(res.date)}</div>
          <div className="h2">{meals.find((m) => m.id === res.date)?.text ?? 'Noch nichts eingetragen'}</div>
          <button className="btn" onClick={closeSheet}>Fertig</button>
        </div>
      );
    case 'query': {
      const p = res.person;
      const evs = p === 'alle' ? eventsOn(events, res.date) : [...eventsOn(events, res.date, p), ...eventsOn(events, res.date, 'alle')];
      const lines = evs.map((e) => `${e.allDay ? 'Ganztägig' : e.start + ' Uhr'}: ${isHidden(e, me) ? 'Belegt' : e.title}${e.person === 'alle' && p !== 'alle' ? ' (alle)' : ''}`);
      return (
        <div className="card confirm">
          <div className="kind"><span className="ic"><Icon name="week" /></span>{p === 'alle' ? 'Wir' : PERSON[p].name} · {longDate(res.date)}</div>
          {lines.length ? <ul className="answer">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : <div className="muted" style={{ fontWeight: 600 }}>Nichts eingetragen.</div>}
          <button className="btn" onClick={closeSheet}>Fertig</button>
        </div>
      );
    }
    default: {
      const text = capitalize(heard);
      return (
        <div className="card confirm">
          <div className="kind"><span className="ic tint-coral"><Icon name="info" /></span>Wohin damit?</div>
          <div className="muted small" style={{ fontWeight: 600 }}>Ich habe den Satz nicht ganz verstanden. Tipp an, was es sein soll:</div>
          <div className="assign">
            <button className="tint-blue" onClick={() => onAssign({ kind: 'event', title: text, date: todayStr(), allDay: true, person: me, icon: guessIcon(text) })}>
              <Icon name="week" />Termin
            </button>
            <button className="tint-green" onClick={() => onAssign({ kind: 'shop', items: parseItems(text).map((d) => ({ ...d, storeId: currentStore })), storeId: currentStore })}>
              <Icon name="cart" />Einkauf
            </button>
            <button className="tint-violet" onClick={() => onAssign({ kind: 'todo', text, person: me })}>
              <Icon name="todo" />Aufgabe
            </button>
            <button className="tint-coral" onClick={() => onAssign({ kind: 'note', text })}>
              <Icon name="pin" />Notiz
            </button>
          </div>
          <button className="btn" onClick={onRetry}><Icon name="mic" size="s" />Nochmal sagen</button>
        </div>
      );
    }
  }
}

function EventConfirm({ res, actions, onSaved }: { res: Extract<ParseResult, { kind: 'event' }>; actions: ReactNode; onSaved: () => void }) {
  const { me } = useApp();
  const [title, setTitle] = useState(res.title);
  const [date, setDate] = useState(res.date);
  const [start, setStart] = useState(res.start ?? '');
  const [endDate, setEndDate] = useState(res.endDate ?? '');
  const [person, setPerson] = useState<Target>(res.person);
  const icon: EventIcon = res.icon;
  return (
    <form
      className="card confirm"
      onSubmit={(e) => {
        e.preventDefault();
        void repo.put('events', {
          id: newId(), ownerId: me, updatedAt: 0, source: 'familienplaner',
          title: title.trim() || res.title, date, person, icon: title.trim() !== res.title ? guessIcon(title) : icon,
          allDay: !start, ...(start ? { start } : {}), ...(res.end && start ? { end: res.end } : {}),
          ...(endDate && endDate > date ? { endDate } : {}),
        });
        onSaved();
      }}
    >
      <div className="kind"><span className="ic"><Icon name={icon} /></span>Termin eintragen?</div>
      <div className="field"><label htmlFor="v-title">Titel</label><input id="v-title" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="grid2">
        <div className="field"><label htmlFor="v-date">Datum</label><input type="date" id="v-date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="v-start">Uhrzeit</label><input type="time" id="v-start" value={start} onChange={(e) => setStart(e.target.value)} /></div>
      </div>
      {res.endDate && <div className="field"><label htmlFor="v-end">Bis</label><input type="date" id="v-end" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></div>}
      <div className="field"><span className="lbl">Für</span><PersonRadios name="v-person" value={person} onChange={setPerson} options={TARGETS} /></div>
      {actions}
    </form>
  );
}

interface DraftRow {
  key: string;
  text: string;
  qty: string;
  unit: string;
  price: string;
  storeId: string;
}

function ShopConfirm({ res, actions, onSaved }: { res: Extract<ParseResult, { kind: 'shop' }>; actions: ReactNode; onSaved: (n: number) => void }) {
  const { me } = useApp();
  const stores = useSortedStores();
  const fallback = stores.some((s) => s.id === res.storeId) ? res.storeId : stores[0]?.id ?? '';
  const [rows, setRows] = useState<DraftRow[]>(() =>
    res.items.map((d, i) => ({
      key: `${i}-${d.text}`,
      text: d.text,
      qty: d.qty !== undefined ? String(d.qty).replace('.', ',') : '',
      unit: d.unit ?? '',
      price: d.price !== undefined ? d.price.toFixed(2).replace('.', ',') : '',
      storeId: stores.some((s) => s.id === d.storeId) ? d.storeId : fallback,
    })),
  );
  const set = (i: number, patch: Partial<DraftRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const num = (v: string) => {
    const n = parseFloat(v.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  const storeNames = [...new Set(rows.map((r) => stores.find((s) => s.id === r.storeId)?.name).filter(Boolean))];

  return (
    <form
      className="card confirm"
      onSubmit={(e) => {
        e.preventDefault();
        const valid = rows.filter((r) => r.text.trim() && r.storeId);
        valid.forEach((r) => {
          const q = num(r.qty);
          const p = num(r.price);
          void repo.put('items', {
            id: newId(), storeId: r.storeId, text: r.text.trim(), done: false, ownerId: me, updatedAt: 0,
            ...(q !== undefined ? { qty: q } : {}),
            ...(r.unit ? { unit: r.unit } : {}),
            ...(p !== undefined ? { price: Math.round(p * 100) / 100 } : {}),
          });
        });
        if (valid[0]) setDevice({ lastStore: valid[valid.length - 1].storeId });
        onSaved(valid.length);
      }}
    >
      <div className="kind tint-green"><span className="ic"><Icon name="cart" /></span>{rows.length === 1 ? 'Auf den Einkaufszettel?' : `${rows.length} Artikel auf den Einkaufszettel?`}</div>
      {storeNames.length > 0 && <div className="muted small" style={{ fontWeight: 700, marginTop: -4 }}>{storeNames.join(' · ')}</div>}
      {rows.map((r, i) => (
        <div key={r.key} className="draft">
          <div className="row">
            <input aria-label="Artikel" value={r.text} onChange={(e) => set(i, { text: e.target.value })} />
            <button type="button" className="iconbtn plain" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`${r.text} entfernen`}>
              <Icon name="x" size="s" />
            </button>
          </div>
          <div className="draft-grid">
            <input aria-label="Menge" inputMode="decimal" placeholder="Anz." value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} />
            <select aria-label="Einheit" value={r.unit} onChange={(e) => set(i, { unit: e.target.value })}>
              <option value="">Einheit</option>
              {Object.entries(UNITS).map(([k, [one]]) => <option key={k} value={k}>{one}</option>)}
            </select>
            <input aria-label="Preis in Euro" inputMode="decimal" placeholder="€" value={r.price} onChange={(e) => set(i, { price: e.target.value })} />
            <select aria-label="Geschäft" value={r.storeId} onChange={(e) => set(i, { storeId: e.target.value })}>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
      ))}
      {res.unknownStore && <div className="muted small">„{res.unknownStore}“ kenne ich nicht. Bitte Geschäft wählen.</div>}
      {rows.length > 0 ? actions : <button type="button" className="btn" onClick={() => onSaved(0)}>Schließen</button>}
    </form>
  );
}

function TodoConfirm({ res, actions, onSaved }: { res: Extract<ParseResult, { kind: 'todo' }>; actions: ReactNode; onSaved: () => void }) {
  const { me } = useApp();
  const [text, setText] = useState(res.text);
  const [person, setPerson] = useState<Target>(res.person);
  return (
    <form
      className="card confirm"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t || person === 'alle') return;
        void repo.put('todos', { id: newId(), person, text: t, done: false, ownerId: me, updatedAt: 0 });
        onSaved();
      }}
    >
      <div className="kind tint-violet"><span className="ic"><Icon name="todo" /></span>Aufgabe anlegen?</div>
      <div className="field"><label htmlFor="v-text">Aufgabe</label><input id="v-text" value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="field"><span className="lbl">Für</span><PersonRadios name="v-person" value={person} onChange={setPerson} options={PEOPLE} /></div>
      {actions}
    </form>
  );
}

function MealConfirm({ res, actions, onSaved }: { res: Extract<ParseResult, { kind: 'meal' }>; actions: ReactNode; onSaved: () => void }) {
  const { me } = useApp();
  const [text, setText] = useState(res.text);
  const [date, setDate] = useState(res.date);
  return (
    <form
      className="card confirm"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t) return;
        void repo.put('meals', { id: date, date, text: t, ownerId: me, updatedAt: 0 });
        onSaved();
      }}
    >
      <div className="kind tint-amber"><span className="ic"><Icon name="essen" /></span>Essen eintragen?</div>
      <div className="field"><label htmlFor="v-meal">Was gibt es?</label><input id="v-meal" value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="field"><label htmlFor="v-mdate">Tag</label><input type="date" id="v-mdate" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      {actions}
    </form>
  );
}

function TextConfirm({ icon, tint, title, text: initial, actions, onSave }: { icon: string; tint: string; title: string; text: string; actions: ReactNode; onSave: (t: string) => void }) {
  const [text, setText] = useState(initial);
  return (
    <form
      className="card confirm"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSave(text.trim());
      }}
    >
      <div className={`kind ${tint}`}><span className="ic"><Icon name={icon} /></span>{title}</div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Text" />
      {actions}
    </form>
  );
}
