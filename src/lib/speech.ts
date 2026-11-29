import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/**
 * Spracherkennung.
 * Android-App: eigener Baustein "Sprache" (native/android/SprachePlugin.java).
 * Browser: Web Speech API (Chrome), falls vorhanden.
 */

interface SprachePlugin {
  available(): Promise<{ available: boolean; permission: boolean }>;
  start(o: { language: string }): Promise<void>;
  stop(): Promise<void>;
  cancel(): Promise<void>;
  addListener(ev: 'partial' | 'final', cb: (d: { matches: string[] }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'level', cb: (d: { rms: number }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'state', cb: (d: { status: string }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'error', cb: (d: { code: number }) => void): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<SprachePlugin>('Sprache');

export type SpeechErrorKind = 'nomatch' | 'permission' | 'unavailable' | 'network' | 'busy' | 'other';

export class SpeechError extends Error {
  constructor(public kind: SpeechErrorKind, message: string) {
    super(message);
  }
}

const MESSAGES: Record<SpeechErrorKind, string> = {
  nomatch: 'Ich habe nichts verstanden.',
  permission: 'Die App darf das Mikrofon nicht benutzen.',
  unavailable: 'Auf diesem Gerät gibt es keine Spracherkennung.',
  network: 'Keine Verbindung zur Spracherkennung. Bitte Internet prüfen.',
  busy: 'Die Spracherkennung ist gerade beschäftigt. Bitte nochmal versuchen.',
  other: 'Die Spracherkennung hat nicht geklappt.',
};

function errorFromCode(code: number): SpeechError {
  // android.speech.SpeechRecognizer.ERROR_*
  const kind: SpeechErrorKind =
    code === 6 || code === 7 ? 'nomatch'
    : code === 9 ? 'permission'
    : code === 1 || code === 2 || code === 4 || code === 11 ? 'network'
    : code === 8 || code === 10 ? 'busy'
    : code === 12 || code === 13 ? 'unavailable'
    : 'other';
  return new SpeechError(kind, MESSAGES[kind]);
}

export interface ListenHandlers {
  /** Zwischentext, während gesprochen wird. */
  onPartial?: (text: string) => void;
  /** Lautstärke 0 bis 1 für die Wellenform. */
  onLevel?: (level: number) => void;
  /** ready = bereit, speaking = es wird gesprochen, processing = wird ausgewertet */
  onState?: (s: 'ready' | 'speaking' | 'processing') => void;
}

export interface Listening {
  /** Bis zu 5 Erkennungs-Vorschläge, der wahrscheinlichste zuerst. */
  result: Promise<string[]>;
  /** Aufnahme beenden und auswerten. */
  stop: () => void;
  /** Abbrechen ohne Ergebnis. */
  cancel: () => void;
}

type WebRecognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onaudiostart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function webCtor(): (new () => WebRecognition) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => WebRecognition) | null;
}

export function speechSupported(): boolean {
  return Capacitor.isNativePlatform() || !!webCtor();
}

export function listen(h: ListenHandlers = {}): Listening {
  return Capacitor.isNativePlatform() ? listenNative(h) : listenWeb(h);
}

function listenNative(h: ListenHandlers): Listening {
  const handles: Promise<PluginListenerHandle>[] = [];
  let done = false;
  const cleanup = () => {
    done = true;
    handles.forEach((p) => p.then((x) => x.remove()).catch(() => undefined));
  };
  let resolveFn!: (v: string[]) => void;
  let rejectFn!: (e: SpeechError) => void;
  const result = new Promise<string[]>((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });
  let lastPartial: string[] = [];

  handles.push(Native.addListener('partial', (d) => {
    lastPartial = d.matches ?? [];
    if (lastPartial[0]) h.onPartial?.(lastPartial[0]);
  }));
  handles.push(Native.addListener('level', (d) => {
    // rms liegt grob zwischen -2 und 10 dB
    h.onLevel?.(Math.max(0, Math.min(1, (d.rms + 2) / 12)));
  }));
  handles.push(Native.addListener('state', (d) => {
    if (d.status === 'ready' || d.status === 'speaking' || d.status === 'processing') h.onState?.(d.status);
  }));
  handles.push(Native.addListener('final', (d) => {
    if (done) return;
    cleanup();
    const m = (d.matches ?? []).filter(Boolean);
    if (m.length) resolveFn(m);
    else if (lastPartial.length) resolveFn(lastPartial);
    else rejectFn(errorFromCode(7));
  }));
  handles.push(Native.addListener('error', (d) => {
    if (done) return;
    cleanup();
    // Abbruch nach Teilergebnis: das Teilergebnis nehmen
    if ((d.code === 5 || d.code === 7) && lastPartial.length) resolveFn(lastPartial);
    else rejectFn(errorFromCode(d.code));
  }));

  Promise.all(handles)
    .then(() => Native.start({ language: 'de-DE' }))
    .catch((e: { code?: string; message?: string }) => {
      if (done) return;
      cleanup();
      const kind: SpeechErrorKind = e?.code === 'PERMISSION' ? 'permission' : e?.code === 'UNAVAILABLE' ? 'unavailable' : 'other';
      rejectFn(new SpeechError(kind, MESSAGES[kind]));
    });

  return {
    result,
    stop: () => void Native.stop().catch(() => undefined),
    cancel: () => {
      cleanup();
      void Native.cancel().catch(() => undefined);
    },
  };
}

function listenWeb(h: ListenHandlers): Listening {
  const Ctor = webCtor();
  if (!Ctor) {
    return {
      result: Promise.reject(new SpeechError('unavailable', MESSAGES.unavailable)),
      stop: () => undefined,
      cancel: () => undefined,
    };
  }
  const rec = new Ctor();
  rec.lang = 'de-DE';
  rec.interimResults = true;
  rec.maxAlternatives = 5;
  rec.continuous = false;

  let finals: string[] = [];
  let partial = '';
  let cancelled = false;
  let failed: SpeechError | null = null;
  let levelTimer: ReturnType<typeof setInterval> | null = null;

  const result = new Promise<string[]>((resolve, reject) => {
    rec.onaudiostart = () => h.onState?.('ready');
    rec.onspeechstart = () => {
      h.onState?.('speaking');
      // Browser liefern keine Lautstärke: sanft simulieren
      levelTimer = setInterval(() => h.onLevel?.(0.25 + Math.random() * 0.6), 120);
    };
    rec.onspeechend = () => h.onState?.('processing');
    rec.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      if (last.isFinal) {
        finals = Array.from({ length: last.length }, (_, i) => last[i].transcript.trim()).filter(Boolean);
      } else {
        partial = last[0]?.transcript ?? '';
        h.onPartial?.(partial);
      }
    };
    rec.onerror = (e) => {
      const kind: SpeechErrorKind =
        e.error === 'no-speech' || e.error === 'aborted' ? 'nomatch'
        : e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'permission'
        : e.error === 'network' ? 'network'
        : 'other';
      failed = new SpeechError(kind, MESSAGES[kind]);
    };
    rec.onend = () => {
      if (levelTimer) clearInterval(levelTimer);
      if (cancelled) return;
      if (finals.length) resolve(finals);
      else if (partial) resolve([partial]);
      else reject(failed ?? new SpeechError('nomatch', MESSAGES.nomatch));
    };
  });

  try {
    rec.start();
  } catch {
    /* schon gestartet */
  }

  return {
    result,
    stop: () => rec.stop(),
    cancel: () => {
      cancelled = true;
      if (levelTimer) clearInterval(levelTimer);
      rec.abort();
    },
  };
}
