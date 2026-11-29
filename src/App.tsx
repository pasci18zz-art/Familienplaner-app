import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { PersonId } from './model/types';
import { PEOPLE, PERSON } from './model/persons';
import { setDevice, useDevice } from './data';
import { SantaHat, Snow, useXmas } from './components/Festive';
import { Ctx, type AppCtx, type SheetSpec, type View } from './components/AppContext';
import { Icon } from './components/Icon';
import { Heute } from './views/Heute';
import { Monat, Woche } from './views/Kalender';
import { Aufgaben, Einkauf, Notizen } from './views/Listen';
import { Einstellungen, Mehr } from './views/Einstellungen';
import { DaySheet, EventSheet, ItemSheet, MealSheet, StoresSheet } from './sheets/Sheets';
import { VoiceSheet } from './sheets/VoiceSheet';

const VIEWS: Record<View, () => JSX.Element> = {
  heute: Heute, woche: Woche, monat: Monat, einkauf: Einkauf,
  aufgaben: Aufgaben, notizen: Notizen, mehr: Mehr, einstellungen: Einstellungen,
};

/* Navigation über den Browser-Verlauf, damit die Android-Zurück-Taste
   erst Fenster schließt, dann zur vorigen Ansicht geht. */
interface NavState { view: View; sheet?: SheetSpec }

function useWidth() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

function Background() {
  return (
    <div className="bg" aria-hidden="true">
      <i className="orb a" /><i className="orb b" /><i className="orb c" /><i className="orb d" /><i className="orb e" /><i className="orb f" />
    </div>
  );
}

function Onboarding() {
  return (
    <>
      <Background />
      <div className="onboard">
        <div className="card stack" style={{ maxWidth: 440, width: '100%', padding: 22 }}>
          <div className="row">
            <span className="who-ic"><Icon name="family" /></span>
            <h1 className="h1">Familienplaner</h1>
          </div>
          <p className="muted" style={{ margin: 0, fontWeight: 600 }}>Wer benutzt dieses Gerät? Das lässt sich später in den Einstellungen ändern.</p>
          {PEOPLE.map((p: PersonId) => (
            <button key={p} className="btn onboard-btn" style={{ background: PERSON[p].bg, color: PERSON[p].fg, borderColor: 'transparent' }} onClick={() => setDevice({ me: p })}>
              {PERSON[p].name}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** Schwebende Glas-Leiste mit gleitender Markierung. Nur Symbole, Beschriftung per aria-label. */
function NavBar({ layout, view, go, onMic, xmas }: { layout: 'phone' | 'tablet'; view: View; go: (v: View) => void; onMic: () => void; xmas: boolean }) {
  const bar = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const tabs: [View, string, string][] =
    layout === 'phone'
      ? [['heute', 'home', 'Heute'], ['woche', 'week', 'Woche'], ['einkauf', 'cart', 'Einkauf'], ['mehr', 'dots', 'Mehr']]
      : [['heute', 'home', 'Heute'], ['woche', 'week', 'Woche'], ['monat', 'month', 'Monat'], ['einkauf', 'cart', 'Einkauf'],
         ['aufgaben', 'todo', 'Aufgaben'], ['notizen', 'notes', 'Pinnwand'], ['einstellungen', 'settings', 'Einstellungen']];
  const active: View = layout === 'phone' && ['monat', 'aufgaben', 'notizen', 'einstellungen'].includes(view) ? 'mehr' : view;

  const place = useCallback(() => {
    const b = bar.current, p = pill.current;
    const on = b?.querySelector<HTMLElement>(`[data-tab="${active}"]`);
    if (!b || !p) return;
    if (!on) {
      p.style.opacity = '0';
      return;
    }
    p.style.opacity = '1';
    p.style.width = `${on.offsetWidth}px`;
    p.style.transform = `translateX(${on.offsetLeft}px)`;
  }, [active]);

  useLayoutEffect(place, [place, layout]);
  useEffect(() => {
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [place]);

  const btn = ([v, icon, label]: [View, string, string]) => (
    <button key={v} className="nv" data-tab={v} onClick={() => go(v)} aria-label={label} aria-current={active === v ? 'page' : undefined}>
      <Icon name={icon} />
    </button>
  );
  const mic = (
    <button key="mic" className="mic" onClick={onMic} aria-label="Sprachbefehl">
      <Icon name="mic" />
      {xmas && <SantaHat />}
    </button>
  );
  return (
    <nav className="navbar" ref={bar} aria-label="Hauptnavigation">
      <span className="nav-pill" ref={pill} />
      {layout === 'phone'
        ? [btn(tabs[0]), btn(tabs[1]), mic, btn(tabs[2]), btn(tabs[3])]
        : [...tabs.map(btn), <span key="sep" className="nav-sep" />, mic]}
    </nav>
  );
}

export function App() {
  const dev = useDevice();
  const width = useWidth();
  const layout: 'phone' | 'tablet' = dev.mode === 'auto' ? (width >= 900 ? 'tablet' : 'phone') : dev.mode;
  const [nav, setNav] = useState<NavState>(() => (history.state as NavState | null)?.view ? (history.state as NavState) : { view: 'heute' });
  const [closing, setClosing] = useState(false);
  const [toastText, setToastText] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mainRef = useRef<HTMLElement>(null);

  const xmas = useXmas();

  useEffect(() => {
    document.documentElement.toggleAttribute('data-xmas', xmas);
  }, [xmas]);

  // Hell/Dunkel
  useEffect(() => {
    const root = document.documentElement;
    if (dev.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', dev.theme);
  }, [dev.theme]);

  useEffect(() => {
    history.replaceState({ view: nav.view } satisfies NavState, '');
    const onPop = (e: PopStateEvent) => {
      setClosing(false);
      setNav((e.state as NavState | null) ?? { view: 'heute' });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // nur beim Start
  }, []);

  const go = useCallback((view: View) => {
    const next: NavState = { view };
    if ((history.state as NavState | null)?.sheet) history.replaceState(next, '');
    else if ((history.state as NavState | null)?.view !== view) history.pushState(next, '');
    setNav(next);
    mainRef.current?.scrollTo({ top: 0 });
  }, []);

  const openSheet = useCallback((sheet: SheetSpec) => {
    setClosing(false);
    setNav((cur) => {
      const next = { view: cur.view, sheet };
      if (cur.sheet) history.replaceState(next, '');
      else history.pushState(next, '');
      return next;
    });
  }, []);

  const closeSheet = useCallback(() => {
    setClosing(true);
    setTimeout(() => {
      if ((history.state as NavState | null)?.sheet) history.back();
      else {
        setClosing(false);
        setNav((cur) => ({ view: cur.view }));
      }
    }, 200);
  }, []);

  const toast = useCallback((t: string) => {
    setToastText(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastText(''), 2200);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && nav.sheet) closeSheet();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav.sheet, closeSheet]);

  const view: View = layout === 'tablet' && nav.view === 'mehr' ? 'heute' : nav.view;

  const ctx = useMemo<AppCtx | null>(
    () => (dev.me ? { me: dev.me, layout, view, go, openSheet, closeSheet, toast } : null),
    [dev.me, layout, view, go, openSheet, closeSheet, toast],
  );

  if (!ctx) return <Onboarding />;

  const Page = VIEWS[view];
  const s = nav.sheet;
  return (
    <Ctx.Provider value={ctx}>
      <Background />
      {xmas && <Snow />}
      <div className="topfade" aria-hidden="true" />
      <div id="app" className={layout}>
        <main ref={mainRef}>
          <div className="page" key={view}>
            <Page />
          </div>
        </main>
        <NavBar layout={layout} view={view} go={go} xmas={xmas} onMic={() => openSheet({ type: 'voice' })} />
      </div>
      {s && (
        <div id="sheetWrap" className={closing ? 'closing' : ''}>
          <div className="scrim" onClick={closeSheet} />
          <div className="sheet" role="dialog" aria-modal="true">
            <div className="grab" />
            {s.type === 'event' && <EventSheet key={`${s.id}-${s.date}`} id={s.id} date={s.date} />}
            {s.type === 'meal' && <MealSheet key={s.date} date={s.date} />}
            {s.type === 'day' && <DaySheet date={s.date} />}
            {s.type === 'stores' && <StoresSheet />}
            {s.type === 'item' && <ItemSheet key={s.id} id={s.id} />}
            {s.type === 'voice' && <VoiceSheet mode={s.mode} storeId={s.storeId} />}
          </div>
        </div>
      )}
      <div id="toast" className={toastText ? 'on' : ''} role="status" aria-live="polite">{toastText}</div>
    </Ctx.Provider>
  );
}
