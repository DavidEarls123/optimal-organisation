import { DEFAULT_PREFS, NOTE_LIMIT, TEXT_SIZES } from './types';
import type { AppState, WatchItem, ShopGroup } from './types';
import { DEFAULT_HABITS, DEFAULT_SECTIONS, DEFAULT_TRACKABLES, TEMPLATES, TEMPLATE_ORDER, TRIP_CATEGORIES } from './catalogue';
import { createWeek, uid } from './week';
import { isoOf, isoWeekId, mondayOf, mondayOfWeekId } from './dates';

export const STATE_VERSION = 1;

export function emptyState(): AppState {
  return {
    habits: DEFAULT_HABITS.map((h) => ({ ...h, def: h.def ? { ...h.def, days: [...h.def.days] } : undefined })),
    templates: JSON.parse(JSON.stringify(TEMPLATES)),
    templateOrder: [...TEMPLATE_ORDER],
    sections: DEFAULT_SECTIONS.map((s) => ({ ...s })),
    trackables: DEFAULT_TRACKABLES.map((t) => ({ ...t })),
    weeks: {},
    watch: [],
    trips: [],
    events: [],
    sample: false,
    prefs: { ...DEFAULT_PREFS },
    version: STATE_VERSION,
  };
}

/** A fresh install: this week only, on the baseline template. */
export function createInitialState(today: Date, templateId = 'general'): AppState {
  const s = emptyState();
  const monday = isoOf(mondayOf(today));
  s.weeks[isoWeekId(mondayOf(today))] = createWeek(s, monday, templateId);
  return s;
}

/** Brings a stored state up to date with habits, trackables and fields added since.
 *  Never removes anything the user has: identity is preserved so history still matches. */
export function migrate(loaded: Partial<AppState> | null): AppState | null {
  if (!loaded || !loaded.weeks || typeof loaded.weeks !== 'object') return null;
  const base = emptyState();
  const s: AppState = {
    ...base,
    ...loaded,
    habits: Array.isArray(loaded.habits) && loaded.habits.length ? loaded.habits : base.habits,
    sections: Array.isArray(loaded.sections) && loaded.sections.length ? loaded.sections : base.sections,
    trackables: Array.isArray(loaded.trackables) && loaded.trackables.length ? loaded.trackables : base.trackables,
    watch: Array.isArray(loaded.watch) ? (loaded.watch as WatchItem[]) : [],
    trips: Array.isArray(loaded.trips) ? loaded.trips : [],
    events: Array.isArray(loaded.events) ? loaded.events : [],
    weeks: loaded.weeks,
    version: STATE_VERSION,
  };

  s.prefs = { ...DEFAULT_PREFS, ...(loaded.prefs ?? {}) };
  if (!['system', 'light', 'dark'].includes(s.prefs.theme)) s.prefs.theme = 'system';
  if (!['kg', 'lb'].includes(s.prefs.weightUnit)) s.prefs.weightUnit = 'kg';
  if (!TEXT_SIZES.some((x) => x.key === s.prefs.textSize)) s.prefs.textSize = DEFAULT_PREFS.textSize;
  // The day used to be markable five different ways. There is one now, so a
  // stored choice is nothing but clutter.
  delete (s.prefs as { dayStyle?: unknown }).dayStyle;

  for (const h of s.habits) if (h.active === undefined) h.active = true;
  // Renamed to TV. Only touched when it still holds the name it shipped with,
  // so a habit renamed by hand keeps whatever it was called.
  for (const h of s.habits) {
    if (h.id !== 'tv') continue;
    if (h.name === 'Watch something') h.name = 'TV';
    if (h.short === 'Watch') h.short = 'TV';
  }
  if (!s.templates || typeof s.templates !== 'object' || !Object.keys(s.templates).length) {
    s.templates = JSON.parse(JSON.stringify(TEMPLATES));
  }
  // A built-in added after this state was saved should still show up.
  for (const [id, tpl] of Object.entries(TEMPLATES)) if (!s.templates[id]) s.templates[id] = JSON.parse(JSON.stringify(tpl));
  if (!Array.isArray(s.templateOrder) || !s.templateOrder.length) s.templateOrder = [...TEMPLATE_ORDER];
  for (const id of Object.keys(s.templates)) if (!s.templateOrder.includes(id)) s.templateOrder.push(id);
  s.templateOrder = s.templateOrder.filter((id) => s.templates[id]);
  s.trackables.forEach((t, i) => { if (typeof t.ci !== 'number') t.ci = i % 12; });

  // Shop items gained a second tick. Anything saved with only `done` meant
  // "on the list", which is what `need` means now — so that is where it goes,
  // rather than reading as already bought.
  const fixShop = (groups: ShopGroup[] | undefined) => {
    if (!Array.isArray(groups)) return;
    for (const g of groups) {
      if (!Array.isArray(g?.items)) { g.items = []; continue; }
      for (const it of g.items) {
        if (typeof it.need !== 'boolean') { it.need = true; it.done = Boolean(it.done); }
      }
    }
  };
  fixShop(s.shopTemplate);

  if (s.hiddenEvents !== undefined) {
    s.hiddenEvents = Array.isArray(s.hiddenEvents)
      ? s.hiddenEvents.filter((x) => typeof x === 'string' && x) : [];
  }

  // The standing packing list used to be headings mapped to plain strings, so
  // a heading could not be renamed without moving everything under it and a
  // line could not ask how many. Carried over as it stands, then the old shape
  // goes: nothing but this reads it.
  if (!Array.isArray(s.packList) || !s.packList.length) {
    const old = loaded.tripTemplate;
    const carried = old && typeof old === 'object' && !Array.isArray(old)
      ? Object.entries(old).map(([name, items]) => ({
        id: uid('pg'),
        name,
        items: (Array.isArray(items) ? items : [])
          .filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
          .map((text) => ({ id: uid('pi'), text })),
      }))
      : [];
    // Nothing stored and nothing to carry stays nothing: the defaults answer
    // for it until something is written, the way the shopping list's do.
    if (carried.length) s.packList = carried; else delete s.packList;
  }
  for (const g of s.packList ?? []) {
    if (!Array.isArray(g.items)) g.items = [];
    for (const it of g.items) if (!it.qty) delete it.qty;
  }
  delete s.tripTemplate;

  // A trip's checklist is as editable as a day now: its own headings, and a
  // note on anything that needs one. Both are repaired rather than trusted.
  for (const trip of s.trips) {
    if (!Array.isArray(trip?.items)) { trip.items = []; continue; }
    // A trip holds what you put on it and nothing else. One build copied the
    // whole standing list onto every trip to be ticked through, which is not
    // what a trip is for; those lines were never chosen, so they go. Anything
    // you imported, typed or ticked says so and stays.
    trip.items = trip.items.filter((it) => it && it.need !== false);
    if (trip.cats !== undefined) {
      const cats = Array.isArray(trip.cats)
        ? trip.cats.filter((x) => typeof x === 'string' && x.trim()) : [];
      if (cats.length) trip.cats = cats; else delete trip.cats;
    }
    // Headings left behind by lines that have gone. A trip's headings come in
    // with what is filed under them, so an empty one is nothing to anybody.
    if (Array.isArray(trip.cats) && Array.isArray(trip.items)) {
      const used = new Set(trip.items.map((x) => x?.cat));
      const kept = trip.cats.filter((c) => used.has(c));
      if (kept.length) trip.cats = kept; else delete trip.cats;
    }
    for (const it of trip.items) {
      if (typeof it.cat !== 'string' || !it.cat) it.cat = (trip.cats ?? TRIP_CATEGORIES)[0];
      it.done = Boolean(it.done);
      // Before there was a choice, everything on a trip's list was on the
      // trip. So it still is: a list that came back with nothing chosen would
      // read as a trip you had not packed for.
      it.need = it.need ?? true;
      if (!it.qty) delete it.qty;
      if (it.amount !== undefined) {
        const amount = typeof it.amount === 'string' ? it.amount.trim().slice(0, 12) : '';
        if (amount && it.need) it.amount = amount; else delete it.amount;
      }
      if (it.note !== undefined) {
        const note = typeof it.note === 'string' ? it.note.slice(0, NOTE_LIMIT).trim() : '';
        if (note) it.note = note; else delete it.note;
      }
    }
  }

  const firstSec = s.sections[0].id;
  for (const [id, w] of Object.entries(s.weeks)) {
    // A week is anchored to its Monday, and its id is which week it is. Weeks
    // made before that was true were anchored to whatever date they were made
    // from — today, if you pressed the button that goes back to today, or the
    // day you picked in the calendar — so they ran from a Wednesday or a
    // Thursday and handed the week after them a start seven days past the
    // wrong one. The id is the week's identity, so it says what the anchor
    // should have been. Nothing else moves: which of the seven days a task is
    // on is its own, and that is what was shown and what was meant.
    const monday = mondayOfWeekId(id);
    if (monday) w.monday = monday;
    w.untracked ??= {};
    w.complete ??= {};
    w.watched ??= {};
    w.habits ??= {};
    w.tasks ??= {};
    w.habitPlan ??= {};
    w.at ??= {};
    w.readings ??= {};
    fixShop(w.shop);
    for (const [d, arr] of Object.entries(w.tasks)) {
      if (!Array.isArray(arr)) { w.tasks[Number(d)] = []; continue; }
      // 'dropped' is gone: a task is either live or deleted outright. Anything
      // still carrying it was discarded by hand, so it goes rather than
      // lingering invisibly now that nothing draws it.
      const live = arr.filter((t) => t && (t as { state?: string }).state !== 'dropped');
      for (const t of live) {
        if (!t.sec || !s.sections.some((x) => x.id === t.sec)) t.sec = firstSec;
        if (t.track === undefined) t.track = null;
        if (t.state !== 'done') t.state = 'open';
        // A note is text or it is nothing. Anything else came from a bad write
        // and would only show up as a dot promising something that is not there.
        if (t.note !== undefined) {
          const note = typeof t.note === 'string' ? t.note.slice(0, NOTE_LIMIT).trim() : '';
          if (note) t.note = note; else delete t.note;
        }
      }
      w.tasks[Number(d)] = live;
    }
  }
  return s;
}
