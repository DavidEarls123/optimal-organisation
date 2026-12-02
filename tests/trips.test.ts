import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, migrate } from '../src/domain/state';
import {
  addPackCat, addTripCat, askHowMany, askOnTrip, defaultPackList, moveTripCat, packBring,
  packCounts,
  packGroupsOf, packImportRows, packListOf, packNeeded, pickPackItem, placeTripItem,
  removePackCat, removeTripCat, renamePackCat, renameTripCat, tripCats, tripOrdered, uid,
} from '../src/domain/week';
import { TRIP_CATEGORIES } from '../src/domain/catalogue';
import type { AppState } from '../src/domain/types';

const TUE = new Date(2026, 8, 15);

/** An empty trip, the way the app makes one. */
function emptyTrip(tplId = 'weekend'): { s: AppState; id: string } {
  const s = createInitialState(TUE, 'run');
  const id = uid('tr');
  s.trips.push({ id, name: 'Lisbon', tplId, start: '2026-10-02', end: '2026-10-05', items: [] });
  return { s, id };
}

/** Everything on the standing list, as lines a trip could be given. */
const allOfIt = (s: AppState) => packGroupsOf(s).flatMap((g) => g.items.map((it) => ({
  cat: g.name, text: it.text, ...(it.qty ? { qty: true } : {}),
})));

/** A trip with the whole standing list brought in — which is the only way
 *  anything gets onto a trip. The tests below are about what happens to lines
 *  once they are there, so they start from a trip that has some. */
function withTrip(tplId = 'weekend'): { s: AppState; id: string } {
  const { s, id } = emptyTrip(tplId);
  packBring(s, id, allOfIt(s));
  return { s, id };
}

test('a new trip is empty, and importing is what puts anything on it', () => {
  // A trip is what you decided to take. Being handed everything you own and
  // then talked out of most of it is not deciding.
  const { s, id } = emptyTrip();
  assert.deepEqual(s.trips[0].items, []);
  assert.deepEqual(packCounts(s.trips[0]), { need: 0, done: 0 });

  packBring(s, id, [{ cat: 'Clothes', text: 'Socks', qty: true, amount: '5' }]);
  assert.deepEqual(s.trips[0].items.map((x) => x.text), ['Socks']);
  assert.equal(s.trips[0].items[0].need, true, 'what you brought in is what you are taking');
  assert.equal(s.trips[0].items[0].qty, true);
  assert.equal(s.trips[0].items[0].amount, '5');
  assert.deepEqual(tripCats(s.trips[0]), ['Clothes'], 'with the heading it needed');
});

test('a trip takes its headings from what was brought in, in that order', () => {
  const { s } = withTrip();
  assert.deepEqual(tripCats(s.trips[0]), packGroupsOf(s).map((g) => g.name));
  assert.equal(addTripCat(s.trips[0], 'Papers'), true);
  assert.equal(tripCats(s.trips[0]).slice(-1)[0], 'Papers');
});

test('a trip with no headings of its own takes them from its own lines', () => {
  // Older trips were saved without any, and the four built-in ones used to
  // stand in — which would file most of a brought-in list under nothing.
  const { s } = withTrip();
  const trip = s.trips[0];
  const was = tripCats(trip);
  delete trip.cats;
  assert.deepEqual(tripCats(trip), was);
  trip.items = [];
  assert.deepEqual(tripCats(trip), [],
    'and with no lines either, no headings: a heading arrives with what it heads');
});

test('a heading is not added twice, whatever the case', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  assert.equal(addTripCat(trip, 'Flights'), false);
  assert.equal(addTripCat(trip, 'FLIGHTS'), false);
  assert.equal(addTripCat(trip, '   '), false, 'and a heading of nothing is not a heading');
});

test('renaming a heading takes everything under it along', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const was = trip.items.filter((x) => x.cat === 'Flights').map((x) => x.id);
  assert.ok(was.length, 'there is something under it to move');
  assert.equal(renameTripCat(trip, 'Flights', 'Getting there'), true);
  assert.ok(!tripCats(trip).includes('Flights'));
  for (const x of was) {
    assert.equal(trip.items.find((y) => y.id === x)?.cat, 'Getting there');
  }
});

test('a heading cannot be renamed onto another one', () => {
  const { s } = withTrip();
  assert.equal(renameTripCat(s.trips[0], 'Flights', 'Activities'), false);
});

test('removing a heading rehomes its items rather than losing them', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const before = trip.items.length;
  const moving = trip.items.filter((x) => x.cat === 'Accommodation').map((x) => x.id);
  assert.equal(removeTripCat(trip, 'Accommodation'), true);
  assert.equal(trip.items.length, before, 'nothing was thrown away');
  for (const x of moving) {
    assert.equal(trip.items.find((y) => y.id === x)?.cat, 'Flights', 'the heading above it');
  }
});

test('the first heading rehomes downwards, and the last one standing stays', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const moving = trip.items.filter((x) => x.cat === 'Flights').map((x) => x.id);
  removeTripCat(trip, 'Flights');
  assert.equal(trip.items.find((y) => y.id === moving[0])?.cat, 'Accommodation');
  trip.cats = ['Only one'];
  assert.equal(removeTripCat(trip, 'Only one'), false, 'a list with no headings is not a list');
});

test('headings move up and down, and stop at the ends', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const [first, second] = tripCats(trip);
  assert.equal(moveTripCat(trip, second, -1), true);
  assert.deepEqual(tripCats(trip).slice(0, 2), [second, first]);
  assert.equal(moveTripCat(trip, second, -1), false, 'the top will not go up');
  const last = tripCats(trip)[tripCats(trip).length - 1];
  assert.equal(moveTripCat(trip, last, 1), false, 'nor the bottom down');
});

test('the drawn order follows the headings, however the array is shuffled', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  trip.items = [...trip.items].reverse();
  const cats = tripCats(trip);
  const seen = tripOrdered(trip).map((x) => cats.indexOf(x.cat));
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b), 'each heading’s items sit together');
  assert.equal(tripOrdered(trip).length, trip.items.length, 'and all of them are drawn');
});

test('an item under a heading that is gone is still drawn, at the end', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  trip.items[0].cat = 'Nowhere';
  const drawn = tripOrdered(trip);
  assert.equal(drawn.length, trip.items.length);
  assert.equal(drawn[drawn.length - 1].cat, 'Nowhere');
});

test('an item dragged into another heading joins it', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const first = tripOrdered(trip)[0];
  placeTripItem(trip, first.id, 0, 'Activities');
  assert.equal(trip.items.find((x) => x.id === first.id)?.cat, 'Activities');
  assert.equal(tripOrdered(trip).length, trip.items.length, 'and nothing is lost on the way');
});

test('an item dropped past the end lands at the end', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const first = tripOrdered(trip)[0];
  placeTripItem(trip, first.id, 999);
  assert.equal(tripOrdered(trip)[trip.items.length - 1].id, first.id);
});

test('a heading a trip does not have is refused rather than filed under it', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const first = tripOrdered(trip)[0];
  placeTripItem(trip, first.id, 0, 'Not a heading');
  assert.ok(tripCats(trip).includes(trip.items.find((x) => x.id === first.id)?.cat ?? ''));
});

test('the standard list takes a heading, and keeps the ones it had', () => {
  const s = createInitialState(TUE, 'run');
  const before = packListOf(s).map((g) => g.name);
  const gid = addPackCat(s, 'Papers');
  assert.ok(gid);
  assert.deepEqual(packListOf(s).map((g) => g.name), [...before, 'Papers']);
  assert.equal(addPackCat(s, 'papers'), null, 'and not the same one twice');
  assert.equal(addPackCat(s, '   '), null, 'and a heading of nothing is not a heading');
});

test('a heading removed from the standard list stays removed', () => {
  // It used to be put back every time the list was read, so removing one
  // lasted until you next looked at it.
  const s = createInitialState(TUE, 'run');
  const [first] = packListOf(s);
  assert.equal(removePackCat(s, first.id), true);
  assert.ok(!packListOf(s).some((g) => g.id === first.id), 'still gone when read again');
});

test('renaming a standard heading keeps its place and its lines', () => {
  const s = createInitialState(TUE, 'run');
  const list = packListOf(s);
  const was = list[1].items.map((x) => x.text);
  assert.equal(renamePackCat(s, list[1].id, 'Getting there'), true);
  assert.equal(packListOf(s)[1].name, 'Getting there', 'in the same place');
  assert.deepEqual(packListOf(s)[1].items.map((x) => x.text), was, 'with what was under it');
  assert.equal(renamePackCat(s, list[1].id, list[0].name), false, 'and not onto another');
});

test('the last standard heading will not be removed', () => {
  const s = createInitialState(TUE, 'run');
  const ids = packListOf(s).map((g) => g.id);
  for (const gid of ids.slice(1)) removePackCat(s, gid);
  assert.equal(removePackCat(s, ids[0]), false);
  assert.equal(packListOf(s).length, 1);
});

test('what the standing list offers a trip is every line, with what it has marked', () => {
  const { s, id } = emptyTrip('race');
  const rows = packImportRows(s, id);
  assert.deepEqual(rows.slice(0, packGroupsOf(s).length).map((g) => g.name),
    packGroupsOf(s).map((g) => g.name));
  assert.ok(rows.every((g) => g.items.every((x) => !x.had)), 'an empty trip has none of it');

  // The kind of trip no longer puts anything on a trip by itself, so its own
  // bits are offered here or they are no use to anybody.
  const extras = rows[rows.length - 1];
  assert.equal(extras.name, 'Race trip extras');
  assert.ok(extras.items.some((x) => x.text === 'Collect race number'));
});

test('a line already on the trip says so and cannot come twice', () => {
  const { s, id } = emptyTrip();
  packBring(s, id, [{ cat: 'Flights', text: 'Check in online' }]);
  const row = packImportRows(s, id).find((g) => g.name === 'Flights');
  assert.equal(row?.items.find((x) => x.text === 'Check in online')?.had, true);
  assert.equal(packBring(s, id, [{ cat: 'Flights', text: 'check in ONLINE' }]), 0);
  assert.equal(s.trips[0].items.length, 1);
});

test('what you take off the standing list stops being offered', () => {
  const { s, id } = emptyTrip();
  const g = packListOf(s).find((x) => x.name === 'Flights');
  assert.ok(g);
  g.items = g.items.filter((x) => x.text !== 'Check in online');
  const row = packImportRows(s, id).find((x) => x.name === 'Flights');
  assert.ok(!row?.items.some((x) => x.text === 'Check in online'));
});

test('bringing in refuses nothing-at-all, and a trip that is not there', () => {
  const { s, id } = emptyTrip();
  assert.equal(packBring(s, id, [{ cat: '  ', text: 'Socks' }]), 0);
  assert.equal(packBring(s, id, [{ cat: 'Clothes', text: '   ' }]), 0);
  assert.equal(packBring(s, 'nope', [{ cat: 'Clothes', text: 'Socks' }]), 0);
  assert.deepEqual(packImportRows(s, 'nope'), []);
  assert.deepEqual(s.trips[0].items, []);
});

test('how many is cut to a label-sized answer on the way in, too', () => {
  const { s, id } = emptyTrip();
  packBring(s, id, [{ cat: 'Clothes', text: 'Socks', qty: true, amount: 'x'.repeat(50) }]);
  assert.equal(s.trips[0].items[0].amount?.length, 12);
});

test('a line that asks how many says so on the trip too', () => {
  // Copied onto the trip as it comes in, so changing the standing list later
  // cannot leave a trip holding an amount for something that has stopped
  // asking for one.
  const { s, id } = emptyTrip();
  const asks = packListOf(s).flatMap((g) => g.items).find((x) => x.qty);
  assert.ok(asks, 'the built-in list has some');
  packBring(s, id, allOfIt(s));
  assert.equal(s.trips[0].items.find((x) => x.text === asks.text)?.qty, true);
});

test('choosing a line can carry how many, and dropping it clears everything', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const socks = trip.items.find((x) => x.qty);
  assert.ok(socks);

  assert.equal(pickPackItem(trip, socks.id, true, '  5  '), true);
  assert.equal(socks.need, true);
  assert.equal(socks.amount, '5', 'tidied, because it is a number not an essay');

  socks.done = true;
  assert.equal(pickPackItem(trip, socks.id, false), true);
  assert.equal(socks.need, false);
  assert.equal(socks.done, false, 'a line you are not taking is not a line you packed');
  assert.equal(socks.amount, undefined, 'and an amount left behind would surprise you later');
});

test('how many is cut to something you could read on a label', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  const it = trip.items[0];
  pickPackItem(trip, it.id, true, 'x'.repeat(50));
  assert.equal(it.amount?.length, 12);
  pickPackItem(trip, it.id, true, '   ');
  assert.equal(it.amount, undefined, 'and nothing written is no answer at all');
});

test('a line that is not there cannot be chosen', () => {
  const { s } = withTrip();
  assert.equal(pickPackItem(s.trips[0], 'nope', true), false);
});

test('packing is what you chose, in the order the headings are in', () => {
  const { s } = withTrip();
  const trip = s.trips[0];
  trip.cats = ['Second', 'First'];
  trip.items = [
    { id: 'a', cat: 'First', text: 'A', done: false, need: true },
    { id: 'b', cat: 'Second', text: 'B', done: false, need: true },
    { id: 'c', cat: 'First', text: 'C', done: false, need: false },
  ];
  assert.deepEqual(packNeeded(trip).map((x) => x.id), ['b', 'a']);
  assert.deepEqual(packCounts(trip), { need: 2, done: 0 });
  trip.items[0].done = true;
  assert.deepEqual(packCounts(trip), { need: 2, done: 1 });
});

test('what you add to the standing list afterwards can be brought in later', () => {
  const { s, id } = withTrip();
  const rows = () => packImportRows(s, id).flatMap((g) => g.items).filter((x) => !x.had);
  assert.deepEqual(rows(), [], 'the trip already has the lot, so there is nothing left to take');

  const gid = addPackCat(s, 'Papers');
  assert.ok(gid);
  packListOf(s).find((g) => g.id === gid)?.items
    .push({ id: 'p1', text: 'Passport' }, { id: 'p2', text: 'Insurance', qty: true });
  assert.deepEqual(rows().map((x) => x.text), ['Passport', 'Insurance']);

  assert.equal(packBring(s, id, [{ cat: 'Papers', text: 'Passport' }]), 1);
  assert.deepEqual(rows().map((x) => x.text), ['Insurance'], 'and only what you took');
  const trip = s.trips[0];
  assert.ok(tripCats(trip).includes('Papers'), 'with the heading it needed');
  assert.equal(trip.items.find((x) => x.text === 'Passport')?.need, true);
});

test('bringing more in never disturbs what you packed or wrote', () => {
  const { s, id } = withTrip();
  const trip = s.trips[0];
  pickPackItem(trip, trip.items[0].id, true, '2');
  trip.items[0].done = true;
  trip.items[1].note = 'the one in the hall';
  const kept = trip.items.map((x) => ({ ...x }));

  const gid = addPackCat(s, 'Papers');
  packListOf(s).find((g) => g.id === gid)?.items.push({ id: 'p1', text: 'Passport' });
  packBring(s, id, [{ cat: 'Papers', text: 'Passport' }]);

  for (const had of kept) {
    assert.deepEqual(s.trips[0].items.find((x) => x.id === had.id), had, had.text);
  }
});

test('a line on the standing list can be told to ask how many, or not to', () => {
  const s = createInitialState(TUE, 'run');
  const it = packListOf(s).flatMap((g) => g.items).find((x) => !x.qty);
  assert.ok(it);
  assert.equal(askHowMany(s, it.id, true), true);
  assert.equal(it.qty, true);
  assert.equal(askHowMany(s, it.id, false), true);
  assert.equal(it.qty, undefined, 'off is absent, not false, so it never clutters a backup');
  assert.equal(askHowMany(s, 'nope', true), false);
});

test('the list a phone with none starts from is a real list, with stable ids', () => {
  // The screen draws this before anything is stored, over and over. Made-up
  // ids would differ every time, and the first edit would go looking for one
  // that had already stopped existing.
  const a = defaultPackList();
  const b = defaultPackList();
  assert.ok(a.length > 0);
  assert.deepEqual(a, b, 'the same list, down to the ids');
  const ids = a.flatMap((g) => [g.id, ...g.items.map((x) => x.id)]);
  assert.equal(new Set(ids).size, ids.length, 'and no two of them the same');
  assert.ok(a.flatMap((g) => g.items).some((x) => x.qty), 'and some of it asks how many');
});

test('showing the default list does not write it', () => {
  const s = createInitialState(TUE, 'run');
  const before = JSON.stringify(s);
  packGroupsOf(s);
  defaultPackList();
  assert.equal(s.packList, undefined, 'nothing was stored by looking');
  assert.equal(JSON.stringify(s), before);
});

test('a list stored empty is given the standard one back', () => {
  const s = createInitialState(TUE, 'run');
  s.packList = [];
  assert.ok(packListOf(s).length > 0);
  assert.ok(packGroupsOf(s).length > 0, 'and reading it answers from the defaults meanwhile');
});

test('asking what the standing list offers does not write anything down', () => {
  // It is asked while the sheet is being drawn, and a function that creates
  // the thing it is asked about creates it where nobody is listening: the
  // screen does not redraw and the disk never hears about it.
  const { s, id } = emptyTrip();
  s.packList = undefined;
  const before = JSON.stringify(s);
  const rows = packImportRows(s, id);
  assert.ok(rows.length > 0, 'and it still answers, from the defaults');
  assert.equal(s.packList, undefined, 'nothing was stored');
  assert.equal(JSON.stringify(s), before, 'nothing at all changed');
});

test('an old standing checklist is carried over, headings and all', () => {
  // It used to be headings mapped to plain strings, so a heading could not be
  // renamed without moving everything under it and a line could not ask how
  // many. What is there is kept, in its order, and the old shape goes.
  const s = createInitialState(TUE, 'run');
  const stored = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  stored.tripTemplate = {
    Flights: ['Book outbound', 'Check in online'],
    Mine: ['Noise-cancelling headphones'],
  };

  const out = migrate(stored as Partial<AppState>);
  assert.ok(out);
  assert.deepEqual(out.packList?.map((g) => g.name), ['Flights', 'Mine']);
  assert.deepEqual(out.packList?.[0].items.map((x) => x.text),
    ['Book outbound', 'Check in online']);
  assert.equal(out.packList?.[1].items[0].qty, undefined, 'nothing asked how many before');
  assert.equal((out as Record<string, unknown>).tripTemplate, undefined, 'and the old shape goes');
});

test('a phone with no standing list of its own is given none to store', () => {
  // The defaults answer for it until something is written, the way the
  // shopping list's do — so a backup still comes back exactly as it went.
  const s = createInitialState(TUE, 'run');
  const out = migrate(JSON.parse(JSON.stringify(s)) as Partial<AppState>);
  assert.ok(out);
  assert.equal(out.packList, undefined);
  assert.ok(packGroupsOf(out).length > 0, 'and it still has a list to show');
});

test('everything on a trip made before there was a choice is being taken', () => {
  // A list that came back with nothing chosen would read as a trip you had
  // not packed for.
  const s = createInitialState(TUE, 'run');
  const stored = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  stored.trips = [{
    id: 'tr1', name: 'Lisbon', tplId: 'holiday', start: '2026-10-23', end: '2026-10-27',
    items: [
      { id: 'c1', cat: 'Flights', text: 'Book outbound', done: true },
      { id: 'c2', cat: 'Flights', text: 'Check in online', done: false },
    ],
  }];

  const out = migrate(stored as Partial<AppState>);
  assert.ok(out);
  assert.deepEqual(out.trips[0].items.map((x) => x.need), [true, true]);
  assert.deepEqual(packCounts(out.trips[0]), { need: 2, done: 1 });
});

test('a line nobody was taking is not on the trip at all', () => {
  // One build copied the whole standing list onto every trip to be ticked
  // through. Those lines were never chosen, so they go, and the headings left
  // with nothing under them go with them.
  const s = createInitialState(TUE, 'run');
  const stored = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  stored.trips = [{
    id: 'tr1', name: 'Lisbon', tplId: 'holiday', start: '2026-10-23', end: '2026-10-27',
    cats: ['Clothes', 'Tech'],
    items: [
      { id: 'c1', cat: 'Clothes', text: 'Socks', done: false, need: false, amount: '5' },
      { id: 'c2', cat: 'Clothes', text: 'Shirts', done: false, need: true, amount: '  3  ' },
      { id: 'c3', cat: 'Clothes', text: 'Shorts', done: false, need: true, amount: 7 },
      { id: 'c4', cat: 'Tech', text: 'Charger', done: false, need: false },
    ],
  }];

  const out = migrate(stored as Partial<AppState>);
  assert.ok(out);
  const trip = out.trips[0];
  assert.deepEqual(trip.items.map((x) => x.id), ['c2', 'c3'], 'only what was being taken');
  assert.equal(trip.items[0].amount, '3', 'tidied');
  assert.equal(trip.items[1].amount, undefined, 'and a number that is not text is no answer');
  assert.deepEqual(trip.cats, ['Clothes'], 'and a heading with nothing left under it goes');
});

test('a trip whose lines all went keeps no headings either', () => {
  const s = createInitialState(TUE, 'run');
  const stored = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  stored.trips = [{
    id: 'tr1', name: 'Lisbon', tplId: 'holiday', start: '2026-10-23', end: '2026-10-27',
    cats: ['Clothes'],
    items: [{ id: 'c1', cat: 'Clothes', text: 'Socks', done: false, need: false }],
  }];
  const out = migrate(stored as Partial<AppState>);
  assert.ok(out);
  assert.deepEqual(out.trips[0].items, []);
  assert.equal(out.trips[0].cats, undefined);
  assert.deepEqual(tripCats(out.trips[0]), []);
});

test('a line you typed onto a trip can be told to ask how many', () => {
  // The standing list says so for the lines that came from it. A line you
  // typed has no entry there to say it, and three of something is three of
  // something however it got onto the list.
  const { s, id } = emptyTrip();
  packBring(s, id, [{ cat: 'Clothes', text: 'Socks' }]);
  const trip = s.trips[0];
  const [socks] = trip.items;
  assert.equal(socks.qty, undefined);

  assert.equal(askOnTrip(trip, socks.id, true), true);
  assert.equal(socks.qty, true);
  pickPackItem(trip, socks.id, true, '5');
  assert.equal(socks.amount, '5');

  assert.equal(askOnTrip(trip, socks.id, false), true);
  assert.equal(socks.qty, undefined, 'off is absent, not false');
  assert.equal(socks.amount, undefined, 'and the answer goes with the question');
  assert.equal(askOnTrip(trip, 'nope', true), false);
});
