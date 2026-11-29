import { useEffect, useState } from 'react';
import type { CalendarEvent, PersonId, Target } from '../model/types';
import { PEOPLE, PERSON, TARGETS, pv } from '../model/persons';
import { useList } from '../data';
import { eventsOn, isHidden } from '../lib/events';
import { addDays, longDate, nowHM, parseYmd, shortDate, todayStr, ymd } from '../lib/dates';
import { holidayOn } from '../lib/holidays';
import { useWeather } from '../lib/weather';
import { VOICE_EXAMPLES } from '../lib/parser';
import { formatPrice } from '../lib/shopItem';
import { adventCandles, daysUntil, festiveGreeting, nextChristmasEve, weekdayShort } from '../lib/season';
import { useApp } from '../components/AppContext';
import { Icon } from '../components/Icon';
import { HolidayBadge } from '../components/Bits';
import { AdventWreath, Lights, useXmas } from '../components/Festive';
import { useSortedStores } from './Listen';

function useClock() {
  const [t, setT] = useState(nowHM());
  const [day, setDay] = useState(todayStr());
  useEffect(() => {
    const id = setInterval(() => {
      setT(nowHM());
      setDay(todayStr());
    }, 5000);
    return () => clearInterval(id);
  }, []);
  return { time: t, today: day };
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 11 ? 'Guten Morgen' : h < 17 ? 'Hallo' : 'Guten Abend';
};

const WEATHER_ICON: Record<string, string> = {
  'clear-day': 'frei', 'clear-night': 'moon', 'partly-cloudy-day': 'cloud', 'partly-cloudy-night': 'cloud', cloudy: 'cloud',
  fog: 'fog', wind: 'cloud', rain: 'rain', sleet: 'rain', snow: 'snow', hail: 'rain', thunderstorm: 'storm',
};

/* ---------- Kacheln ---------- */

function WeatherTile() {
  const { weather, error } = useWeather();
  return (
    <div className="tile glass tint-sky">
      <div className="tile-top">
        <span className="ic"><Icon name={weather ? WEATHER_ICON[weather.icon] ?? 'cloud' : 'cloud'} /></span>
        <span className="lbl grow">Wetter</span>
      </div>
      <div className="val">{weather?.temp != null ? `${weather.temp}°` : '–'}</div>
      <div className="sub">
        {weather ? weather.text : error ? 'Kein Internet' : 'Lädt …'}
        {weather?.max != null && <span className="tab-num"> · {weather.max}° / {weather.min}°</span>}
      </div>
      <div className="src">Dillenburg · Deutscher Wetterdienst</div>
    </div>
  );
}

function MealTile({ date }: { date: string }) {
  const { openSheet } = useApp();
  const meal = useList('meals').find((m) => m.id === date)?.text;
  return (
    <button className="tile tint-amber" onClick={() => openSheet({ type: 'meal', date })}>
      <div className="tile-top">
        <span className="ic"><Icon name="essen" /></span>
        <span className="lbl grow">Heute gibt es</span>
        <Icon name="pencil" size="s" />
      </div>
      <div className="txt">{meal ?? <span className="muted">Noch nichts eingetragen</span>}</div>
    </button>
  );
}

/** Nächster Termin ab jetzt (heute später oder an den nächsten Tagen). */
function nextEvent(events: CalendarEvent[], today: string): { e: CalendarEvent; date: string } | null {
  const now = nowHM();
  for (let i = 0; i < 45; i++) {
    const ds = ymd(addDays(parseYmd(today), i));
    const list = eventsOn(events, ds).filter((e) => (i === 0 ? !e.allDay && (e.start ?? '') >= now : true));
    if (list.length) return { e: list[0], date: ds };
  }
  return null;
}

function whenLabel(date: string, today: string, start?: string) {
  const d = daysUntil(date, parseYmd(today));
  if (d === 0 && start) {
    const [h, m] = start.split(':').map(Number);
    const n = new Date();
    const mins = h * 60 + m - (n.getHours() * 60 + n.getMinutes());
    if (mins <= 0) return 'Jetzt';
    if (mins < 60) return `In ${mins} Min.`;
    return `In ${Math.floor(mins / 60)} Std.${mins % 60 >= 30 ? ' 30' : ''} · ${start}`;
  }
  const day = d === 1 ? 'Morgen' : d === 2 ? 'Übermorgen' : `${weekdayShort(date)} ${shortDate(date)}`;
  return start ? `${day} · ${start}` : day;
}

function NextTile({ today, wide }: { today: string; wide?: boolean }) {
  const { me, openSheet } = useApp();
  const events = useList('events');
  const n = nextEvent(events, today);
  if (!n) {
    return (
      <div className={`tile glass next tint-blue${wide ? ' wide' : ''}`}>
        <div className="tile-top"><span className="ic"><Icon name="clock" /></span><span className="lbl grow">Als Nächstes</span></div>
        <div className="txt muted">Nichts geplant</div>
      </div>
    );
  }
  const hidden = isHidden(n.e, me);
  return (
    <button className={`tile next${wide ? ' wide' : ''}`} style={pv(n.e.person)} onClick={() => openSheet({ type: 'event', id: n.e.id, date: n.date })}>
      <div className="tile-top">
        <span className="ic" style={{ background: 'var(--bg-c)', color: 'var(--fg-c)' }}><Icon name={hidden ? 'lock' : n.e.icon} /></span>
        <span className="lbl grow">Als Nächstes</span>
      </div>
      <div className="when">{whenLabel(n.date, today, n.e.allDay ? undefined : n.e.start)}</div>
      <div className="txt">{hidden ? 'Belegt' : n.e.title}</div>
      <div className="sub">{n.e.person === 'alle' ? 'Alle zusammen' : PERSON[n.e.person].name}</div>
    </button>
  );
}

/** Countdown: im Advent bis Heiligabend, sonst bis zum nächsten Feiertag, Geburtstag oder Urlaub. */
function useCountdown(today: string, xmas: boolean): { title: string; days: number; icon: string } | null {
  const events = useList('events');
  if (xmas) {
    const target = nextChristmasEve(parseYmd(today));
    const d = daysUntil(target, parseYmd(today));
    if (d >= 0 && d <= 40) return { title: d === 0 ? 'Heute ist Heiligabend' : 'bis Heiligabend', days: d, icon: 'tree' };
  }
  for (let i = 1; i <= 60; i++) {
    const ds = ymd(addDays(parseYmd(today), i));
    const special = eventsOn(events, ds).find((e) => (e.icon === 'cake' || e.icon === 'urlaub') && !e.private);
    if (special) return { title: `bis ${special.title}`, days: i, icon: special.icon };
    const h = holidayOn(ds);
    if (h) return { title: `bis ${h}`, days: i, icon: 'sparkles' };
  }
  return null;
}

function CountdownTile({ c, xmas }: { c: { title: string; days: number; icon: string }; xmas: boolean }) {
  return (
    <div className="tile glass countdown tint-coral">
      <div className="tile-top">
        <span className="ic"><Icon name={c.icon} /></span>
        <span className="lbl grow">{xmas ? 'Advent' : 'Countdown'}</span>
      </div>
      {c.days === 0 ? (
        <div className="txt">{c.title}</div>
      ) : (
        <>
          <div className="val">{c.days}<small>{c.days === 1 ? 'Tag' : 'Tage'}</small></div>
          <div className="sub">{c.title}</div>
        </>
      )}
      {xmas && <AdventWreath lit={adventCandles(parseYmd(todayStr()))} />}
    </div>
  );
}

function summaryOf(events: CalendarEvent[], s: string, p: Target, me: PersonId) {
  return eventsOn(events, s, p).map((e) =>
    isHidden(e, me) ? `${e.start ? e.start + ' ' : ''}belegt` : `${e.allDay ? '' : e.start + ' '}${e.title}`,
  );
}

function WhoCard({ date }: { date: string }) {
  const { me, openSheet } = useApp();
  const events = useList('events');
  const rows: Target[] = [...PEOPLE, ...(eventsOn(events, date, 'alle').length ? (['alle'] as Target[]) : [])];
  return (
    <section className="who">
      <div className="who-head">
        <span className="who-ic"><Icon name="users" /></span>
        <span className="h2" style={{ flex: 1 }}>Wer hat heute was</span>
      </div>
      {rows.map((p) => {
        const items = summaryOf(events, date, p, me);
        return (
          <button key={p} className="who-row" style={pv(p)} onClick={() => openSheet({ type: 'day', date })}>
            <span className="avatar">{p === 'alle' ? <Icon name="users" size="s" /> : PERSON[p].name[0]}</span>
            <span className="grow">
              <span className="name" style={{ display: 'block' }}>{p === 'alle' ? 'Alle zusammen' : PERSON[p].name}</span>
              <span className={`sum${items.length ? '' : ' none'}`}>{items.length ? items.join(' · ') : 'Nichts vor'}</span>
            </span>
            <Icon name="chevR" size="s" />
          </button>
        );
      })}
    </section>
  );
}

/** Die nächsten Tage als Streifen: Punkte pro Person mit Terminen, Gabel wenn Essen eingetragen. */
function DaysStrip({ today }: { today: string }) {
  const { openSheet } = useApp();
  const events = useList('events');
  const meals = useList('meals');
  const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(parseYmd(today), i)));
  return (
    <section className="stack" style={{ gap: 8 }}>
      <div className="label" style={{ paddingLeft: 6 }}>Die nächsten Tage</div>
      <div className="days">
        {days.map((ds) => {
          const evs = eventsOn(events, ds);
          const who = TARGETS.filter((p) => evs.some((e) => e.person === p));
          const meal = meals.some((m) => m.id === ds);
          return (
            <button key={ds} className={`dayp glass${ds === today ? ' today' : ''}${holidayOn(ds) ? ' hol' : ''}`} onClick={() => openSheet({ type: 'day', date: ds })} aria-label={`${longDate(ds)}, ${evs.length} Termine`}>
              <span className="wd">{ds === today ? 'Heute' : weekdayShort(ds)}</span>
              <span className="dn">{parseYmd(ds).getDate()}</span>
              <span className="dots">{who.map((p) => <i key={p} style={pv(p)} />)}</span>
              <span className="ml">{meal && <Icon name="essen" size="s" />}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ShopTile() {
  const { go } = useApp();
  const items = useList('items');
  const stores = useSortedStores();
  const open = items.filter((i) => !i.done);
  const byStore = stores.map((st) => ({ st, n: open.filter((i) => i.storeId === st.id).length })).filter((x) => x.n);
  const sum = open.reduce((a, i) => a + (i.price ?? 0), 0);
  return (
    <button className="tile tint-green" onClick={() => go('einkauf')}>
      <div className="tile-top">
        <span className="ic"><Icon name="cart" /></span>
        <span className="lbl grow">Einkauf</span>
      </div>
      <div className="val">{open.length}<small>offen</small></div>
      <ul className="lines">
        {byStore.slice(0, 3).map((x) => (
          <li key={x.st.id}><span>{x.st.name}</span><span className="muted tab-num">{x.n}</span></li>
        ))}
        {!byStore.length && <li className="muted">Alles erledigt</li>}
      </ul>
      {sum > 0 && <div className="sub">ca. {formatPrice(sum)}</div>}
    </button>
  );
}

function TodoTile() {
  const { go } = useApp();
  const open = useList('todos').filter((t) => !t.done);
  return (
    <button className="tile tint-violet" onClick={() => go('aufgaben')}>
      <div className="tile-top">
        <span className="ic"><Icon name="todo" /></span>
        <span className="lbl grow">Aufgaben</span>
      </div>
      <div className="val">{open.length}<small>offen</small></div>
      <ul className="lines">
        {open.slice(0, 3).map((t) => (
          <li key={t.id}><span>{t.text}</span><span style={{ color: PERSON[t.person].fg, fontWeight: 800, flex: 'none' }}>{PERSON[t.person].name[0]}</span></li>
        ))}
        {!open.length && <li className="muted">Nichts offen</li>}
      </ul>
    </button>
  );
}

function NoteTile({ cls }: { cls: string }) {
  const { go } = useApp();
  const notes = [...useList('notes')].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <button className={`tile tint-coral ${cls}`} onClick={() => go('notizen')}>
      <div className="tile-top">
        <span className="ic"><Icon name="pin" /></span>
        <span className="lbl grow">Pinnwand</span>
        {notes.length > 1 && <span className="sub">+{notes.length - 1}</span>}
      </div>
      <div className="txt" style={{ fontSize: 16 }}>{notes[0]?.text ?? <span className="muted">Keine Notizen</span>}</div>
    </button>
  );
}

/** Jeden Tag ein anderer Beispielsatz zum Ausprobieren. */
function TipTile({ cls, today }: { cls: string; today: string }) {
  const { openSheet } = useApp();
  const d = parseYmd(today);
  const dayOfYear = Math.floor((d.getTime() - new Date(d.getFullYear(), 0, 1).getTime()) / 864e5);
  const tip = VOICE_EXAMPLES[dayOfYear % VOICE_EXAMPLES.length];
  return (
    <button className={`tile tip tint-blue ${cls}`} onClick={() => openSheet({ type: 'voice' })}>
      <div className="tile-top">
        <span className="ic"><Icon name="mic" /></span>
        <span className="lbl grow">Sag einfach</span>
        <Icon name="chevR" size="s" />
      </div>
      <div className="q">{tip}</div>
    </button>
  );
}

export function Heute() {
  const { layout, me } = useApp();
  const { time, today: s } = useClock();
  const xmas = useXmas();
  const countdown = useCountdown(s, xmas);
  const hello = (xmas && festiveGreeting(parseYmd(s))) || greeting();

  if (layout === 'tablet') {
    return (
      <div className="stack stagger" style={{ gap: 16 }}>
        {xmas && <Lights count={20} />}
        <section className="dash-hero">
          <div className="clockbox">
            <div className="clock">{time}</div>
            <div className="date">{longDate(s)} {parseYmd(s).getFullYear()} <HolidayBadge date={s} /></div>
          </div>
          <MealTile date={s} />
          <WeatherTile />
        </section>
        <section className="dash-grid">
          <WhoCard date={s} />
          {countdown ? <CountdownTile c={countdown} xmas={xmas} /> : <TipTile cls="" today={s} />}
          <NextTile today={s} />
          <ShopTile />
          <TodoTile />
        </section>
        <DaysStrip today={s} />
        <section className="dash-grid">
          <NoteTile cls="span2" />
          {countdown ? <TipTile cls="span2" today={s} /> : <div />}
        </section>
      </div>
    );
  }

  return (
    <div className="stack stagger">
      <header className="hero greet">
        <div>
          <div className="eyebrow">{longDate(s)} · {time}</div>
          <h1>{hello}, {PERSON[me].name}</h1>
        </div>
        <HolidayBadge date={s} />
      </header>
      {xmas && <Lights />}
      <div className="tiles">
        <MealTile date={s} />
        <WeatherTile />
      </div>
      <div className="tiles">
        {countdown && <CountdownTile c={countdown} xmas={xmas} />}
        <NextTile today={s} wide={!countdown} />
      </div>
      <WhoCard date={s} />
      <DaysStrip today={s} />
      <div className="tiles">
        <ShopTile />
        <TodoTile />
        <NoteTile cls="wide" />
        <TipTile cls="wide" today={s} />
      </div>
    </div>
  );
}

