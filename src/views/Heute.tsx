import { useEffect, useState } from 'react';
import type { CalendarEvent, PersonId, Target } from '../model/types';
import { PEOPLE, PERSON, pv } from '../model/persons';
import { useList } from '../data';
import { eventsOn, isHidden } from '../lib/events';
import { longDate, nowHM, parseYmd, todayStr } from '../lib/dates';
import { useWeather } from '../lib/weather';
import { useApp } from '../components/AppContext';
import { Icon } from '../components/Icon';
import { HolidayBadge } from '../components/Bits';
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

function MealTile({ date, wide }: { date: string; wide?: boolean }) {
  const { openSheet } = useApp();
  const meal = useList('meals').find((m) => m.id === date)?.text;
  return (
    <button className={`tile tint-amber${wide ? ' wide' : ''}`} onClick={() => openSheet({ type: 'meal', date })}>
      <div className="tile-top">
        <span className="ic"><Icon name="essen" /></span>
        <span className="lbl grow">Heute gibt es</span>
        <Icon name="pencil" size="s" />
      </div>
      <div className="txt">{meal ?? <span className="muted">Noch nichts eingetragen</span>}</div>
    </button>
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

function ShopTile() {
  const { go } = useApp();
  const items = useList('items');
  const stores = useSortedStores();
  const open = items.filter((i) => !i.done);
  const byStore = stores.map((st) => ({ st, n: open.filter((i) => i.storeId === st.id).length })).filter((x) => x.n);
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

function NoteTile({ wide, span2 }: { wide?: boolean; span2?: boolean }) {
  const { go } = useApp();
  const notes = [...useList('notes')].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <button className={`tile tint-coral${wide ? ' wide' : ''}${span2 ? ' span2' : ''}`} onClick={() => go('notizen')}>
      <div className="tile-top">
        <span className="ic"><Icon name="pin" /></span>
        <span className="lbl grow">Pinnwand</span>
        {notes.length > 1 && <span className="sub">+{notes.length - 1}</span>}
      </div>
      <div className="txt" style={{ fontSize: 16 }}>{notes[0]?.text ?? <span className="muted">Keine Notizen</span>}</div>
    </button>
  );
}

export function Heute() {
  const { layout, me } = useApp();
  const { time, today: s } = useClock();

  if (layout === 'tablet') {
    return (
      <div className="stack stagger" style={{ gap: 16 }}>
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
          <ShopTile />
          <TodoTile />
          <NoteTile span2 />
        </section>
      </div>
    );
  }

  return (
    <div className="stack stagger">
      <header className="hero greet">
        <div>
          <div className="eyebrow">{longDate(s)} · {time}</div>
          <h1>{greeting()}, {PERSON[me].name}</h1>
        </div>
        <HolidayBadge date={s} />
      </header>
      <div className="tiles">
        <MealTile date={s} />
        <WeatherTile />
      </div>
      <WhoCard date={s} />
      <div className="tiles">
        <ShopTile />
        <TodoTile />
        <NoteTile wide />
      </div>
    </div>
  );
}
