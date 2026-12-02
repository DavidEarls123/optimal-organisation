import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { Text } from '../../src/ui/type';

import {
  AskToggle, Body, Button, Chip, Composer, CornerMark, DateButton, Empty, Field, Glyph, Mono,
  Note, Screen, Section, SectionHead, Sheet, Tick,
} from '../../src/ui/primitives';
import { useStore } from '../../src/store/store';
import { useTheme } from '../../src/theme/ThemeProvider';
import { radius } from '../../src/theme/tokens';
import { daysUntil, parseISO } from '../../src/domain/dates';
import { TRIP_TEMPLATES } from '../../src/domain/catalogue';
import {
  AMOUNT_LIMIT, addTripCat, askOnTrip, moveTripCat, packBring, packCounts, packImportRows,
  pickPackItem, placeTripItem, removeTripCat, renameTripCat, tripCats, tripOrdered, uid,
} from '../../src/domain/week';
import type { PackPick } from '../../src/domain/week';
import { useListDrag } from '../../src/ui/useListDrag';
import { NOTE_LIMIT } from '../../src/domain/types';
import type { Trip, TripItem } from '../../src/domain/types';

/** As long as a line on a checklist can be. */
const ITEM_LIMIT = 120;

const unit = (n: number) => (n === 0 ? 'today' : n === 1 ? 'day' : 'days');
const fmt = (iso: string) =>
  parseISO(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });



export default function AheadScreen() {
  const t = useTheme();
  const router = useRouter();
  const { state, today, update } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [newTrip, setNewTrip] = useState({ name: '', start: '', end: '', tplId: 'weekend' });
  const [addingTrip, setAddingTrip] = useState(false);
  const [addingEvent, setAddingEvent] = useState(false);
  const [past, setPast] = useState(false);
  /** The trip being changed, held as a draft so nothing moves under you while
   *  you are typing a name or picking a date. */
  const [editing, setEditing] = useState<
    { id: string; name: string; start: string; end: string; tplId: string } | null>(null);
  const [newEvent, setNewEvent] = useState({ name: '', date: '' });

  const trips = state.trips
    .filter((x) => daysUntil(x.end, today) >= 0)
    .sort((a, b) => a.start.localeCompare(b.start));
  const events = state.events
    .filter((x) => daysUntil(x.date, today) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  /** The trip bringing lines in from the standing list, or none. One sheet at
   *  a time, opened from the card itself: a sheet opened from inside another
   *  one leaves something invisible behind on iOS that catches every tap. */
  const [bringFor, setBringFor] = useState<string | null>(null);

  // Gone, not deleted. A trip you have taken is a thing you did, and a
  // countdown that has run out is a thing that happened: what you packed,
  // what you forgot, when it was. It stops being news and goes in the back.

  const been = [
    ...state.trips.filter((x) => daysUntil(x.end, today) < 0)
      .map((x) => ({ kind: 'trip' as const, when: x.end, trip: x })),
    ...state.events.filter((x) => daysUntil(x.date, today) < 0)
      .map((x) => ({ kind: 'event' as const, when: x.date, event: x })),
  ].sort((a, b) => b.when.localeCompare(a.when));

  const rail = [
    ...trips.map((x) => ({ key: x.id, date: x.start, end: x.end, label: x.name, trip: true })),
    ...events.map((x) => ({ key: x.id, date: x.date, end: x.date, label: x.name, trip: false })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);

  return (
    <Screen>
      <Body>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: -10 }}>
          <CornerMark />
          <Mono style={{ letterSpacing: 1.6, textTransform: 'uppercase', fontSize: 11 }}>
            Coming up
          </Mono>
        </View>
        <Section>
          <SectionHead title="Coming up" right={`${trips.length + events.length} tracked`} />
          {rail.length === 0 ? <Empty>Nothing on the horizon.</Empty> : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
              {rail.map((x) => {
                const n = daysUntil(x.date, today);
                const here = x.trip && n <= 0 && daysUntil(x.end, today) >= 0;
                const total = daysUntil(x.end, today) - daysUntil(x.date, today) + 1;
                const soon = !here && n <= 7;
                return (
                  <View key={x.key} style={{ minWidth: 104, maxWidth: 170, borderWidth: 1,
                    borderRadius: radius.lg, padding: 11,
                    borderColor: here ? t.hit : soon ? t.accentLine : t.rule,
                    backgroundColor: here ? t.hitSoft : soon ? t.accentSoft : t.sheet }}>
                    <Text style={{ fontSize: 27, fontWeight: '700', letterSpacing: -1,
                      fontVariant: ['tabular-nums'],
                      color: here ? t.hit : soon ? t.accent : t.ink }}>
                      {here ? 1 - n : n}
                    </Text>
                    <Mono style={{ letterSpacing: 1.4, textTransform: 'uppercase', fontSize: 9.5,
                      marginBottom: 5 }}>
                      {here ? `of ${total}` : unit(n)}
                    </Mono>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: t.ink }} numberOfLines={1}>
                      {x.label}
                    </Text>
                    <Mono style={{ fontSize: 10, marginTop: 1 }}>{fmt(x.date)}</Mono>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </Section>

        <Section>
          <SectionHead title="Trips" right={`${trips.length} upcoming`} />
          <Button tone="ghost" title="Edit the standard list"
            onPress={() => router.push('/trip-template')} />
          {trips.length === 0 ? <Empty>No trips booked in.</Empty> : null}
          {trips.map((trip) => (
            <TripCard
              key={trip.id}
              trip={trip}
              today={today}
              expanded={open === trip.id}
              onToggle={() => setOpen(open === trip.id ? null : trip.id)}
              onEdit={() => setEditing({ id: trip.id, name: trip.name, start: trip.start,
                end: trip.end, tplId: trip.tplId })}
              onBring={() => setBringFor(trip.id)}
            />
          ))}

          <Button tone="ghost" title="+ Add a trip" onPress={() => setAddingTrip(true)} />

          <Sheet
            open={addingTrip}
            title="Add a trip"
            onClose={() => setAddingTrip(false)}
          >
            <Field value={newTrip.name} placeholder="Where to?" maxLength={40} autoFocus
              onChangeText={(v) => setNewTrip((p) => ({ ...p, name: v }))} />
            <View style={{ flexDirection: 'row', gap: 7 }}>
              <DateButton
                title="Going out"
                placeholder="From…"
                value={newTrip.start}
                onChange={(v) => setNewTrip((p) => ({ ...p, start: v, end: p.end && p.end < v ? v : p.end }))}
              />
              <DateButton
                title="Coming back"
                placeholder="To…"
                value={newTrip.end}
                minimum={/^\d{4}-\d{2}-\d{2}$/.test(newTrip.start)
                  ? parseISO(newTrip.start) : undefined}
                onChange={(v) => setNewTrip((p) => ({ ...p, end: v }))}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 7, flexWrap: 'wrap' }}>
              {Object.entries(TRIP_TEMPLATES).map(([k, v]) => (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: newTrip.tplId === k }}
                  onPress={() => setNewTrip((p) => ({ ...p, tplId: k }))}
                  style={{ borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 11,
                    paddingVertical: 5,
                    borderColor: newTrip.tplId === k ? t.accent : t.rule,
                    backgroundColor: newTrip.tplId === k ? t.accentSoft : 'transparent' }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '600',
                    color: newTrip.tplId === k ? t.accent : t.ink2 }}>{v.name}</Text>
                </Pressable>
              ))}
            </View>
            <Button title="Add trip" onPress={() => {
              const { name, start, tplId } = newTrip;
              if (!name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return;
              const end = /^\d{4}-\d{2}-\d{2}$/.test(newTrip.end) && newTrip.end >= start
                ? newTrip.end : start;
              const id = uid('tr');
              update((d) => {
                // Empty. A trip is what you decided to take, and deciding is
                // done by bringing lines in from the standing list — not by
                // being handed everything you own and talked out of most of
                // it. Its headings arrive with what gets filed under them.
                d.trips.push({ id, name: name.trim(), tplId, start, end, items: [] });
              });
              setOpen(id);
              setAddingTrip(false);
              setNewTrip({ name: '', start: '', end: '', tplId: 'weekend' });
            }} />
            <Note>
              A trip starts empty. Bring in what it wants from the standard list, which is where
              everything you might take or arrange is written down. The type is a label and a
              set of extras you can bring in too: a race trip offers number collection, the
              course map and kit in hand luggage.
            </Note>
          </Sheet>
        </Section>

        <BringIn
          tripId={bringFor}
          rows={bringFor ? packImportRows(state, bringFor) : []}
          onClose={() => setBringFor(null)}
          onBring={(picks) => {
            if (!bringFor) return;
            update((d) => { packBring(d, bringFor, picks); }, 'bringing those in');
            setBringFor(null);
          }}
        />

        {been.length ? (
          <Section>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: past }}
              accessibilityLabel={past ? 'Hide what has been' : 'Show what has been'}
              onPress={() => setPast(!past)}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: t.rule,
                paddingBottom: 6, gap: 10 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <Glyph name={past ? 'chevron.down' : 'chevron.right'}
                  fallback={past ? '▾' : '▸'} size={10} colour={t.ink3} />
                <Mono style={{ fontSize: 11.5, letterSpacing: 1.3, textTransform: 'uppercase',
                  fontWeight: '700', color: t.ink2 }}>Been and gone</Mono>
              </View>
              <Mono>{String(been.length)}</Mono>
            </Pressable>
            {past ? been.map((x) => (x.kind === 'trip' ? (
              <TripCard
                key={x.trip.id}
                trip={x.trip}
                today={today}
                expanded={open === x.trip.id}
                onToggle={() => setOpen(open === x.trip.id ? null : x.trip.id)}
                onEdit={() => setEditing({ id: x.trip.id, name: x.trip.name,
                  start: x.trip.start, end: x.trip.end, tplId: x.trip.tplId })}
                onBring={() => setBringFor(x.trip.id)}
              />
            ) : (
              <View key={x.event.id} style={{ flexDirection: 'row', alignItems: 'center',
                gap: 11, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: t.rule2 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14.5, color: t.ink2 }}>{x.event.name}</Text>
                  <Mono style={{ fontSize: 10.5 }}>{fmt(x.event.date)}</Mono>
                </View>
                <Mono style={{ fontSize: 10.5 }}>
                  {`${Math.abs(daysUntil(x.event.date, today))} ${unit(Math.abs(daysUntil(x.event.date, today)))} ago`}
                </Mono>
                <Pressable accessibilityRole="button"
                  accessibilityLabel={`Remove ${x.event.name}`} hitSlop={6}
                  onPress={() => update((d) => {
                    d.events = d.events.filter((y) => y.id !== x.event.id);
                  }, 'deleting that')}>
                  <Text style={{ color: t.ink3, fontSize: 15 }}>✕</Text>
                </Pressable>
              </View>
            ))) : null}
          </Section>
        ) : null}

        <Sheet
          open={editing !== null}
          title={editing?.name ? `Edit ${editing.name}` : 'Edit trip'}
          onClose={() => setEditing(null)}
          footer={editing ? (
            <>
              <View style={{ flex: 1 }}>
                <Button
                  tone="ghost"
                  title="Delete trip"
                  onPress={() => Alert.alert(
                    `Delete ${editing.name}?`,
                    'The trip and everything on its checklist goes. Undo puts it back.',
                    [{ text: 'Cancel', style: 'cancel' },
                     {
                       text: 'Delete',
                       style: 'destructive',
                       onPress: () => {
                         update((d) => {
                           d.trips = d.trips.filter((x) => x.id !== editing.id);
                         }, 'deleting that trip');
                         setEditing(null);
                       },
                     }],
                  )}
                />
              </View>
              <Button
                title="Save"
                onPress={() => {
                  const name = editing.name.trim();
                  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(editing.start)) return;
                  const end = /^\d{4}-\d{2}-\d{2}$/.test(editing.end)
                    && editing.end >= editing.start ? editing.end : editing.start;
                  update((d) => {
                    const trip = d.trips.find((x) => x.id === editing.id);
                    if (!trip) return;
                    trip.name = name;
                    trip.start = editing.start;
                    trip.end = end;
                    trip.tplId = editing.tplId;
                  }, 'changing that trip');
                  setEditing(null);
                }}
              />
            </>
          ) : null}
        >
          {editing ? (
            <>
              <Field
                value={editing.name}
                placeholder="Where to?"
                maxLength={40}
                onChangeText={(v) => setEditing((p) => (p ? { ...p, name: v } : p))}
              />
              <View style={{ flexDirection: 'row', gap: 7 }}>
                <DateButton
                  title="Going out"
                  placeholder="From…"
                  value={editing.start}
                  onChange={(v) => setEditing((p) => (p
                    ? { ...p, start: v, end: p.end && p.end < v ? v : p.end } : p))}
                />
                <DateButton
                  title="Coming back"
                  placeholder="To…"
                  value={editing.end}
                  minimum={/^\d{4}-\d{2}-\d{2}$/.test(editing.start)
                    ? parseISO(editing.start) : undefined}
                  onChange={(v) => setEditing((p) => (p ? { ...p, end: v } : p))}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 7, flexWrap: 'wrap' }}>
                {Object.entries(TRIP_TEMPLATES).map(([k, v]) => (
                  <Pressable
                    key={k}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: editing.tplId === k }}
                    onPress={() => setEditing((p) => (p ? { ...p, tplId: k } : p))}
                    style={{ borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 11,
                      paddingVertical: 5,
                      borderColor: editing.tplId === k ? t.accent : t.rule,
                      backgroundColor: editing.tplId === k ? t.accentSoft : 'transparent' }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '600',
                      color: editing.tplId === k ? t.accent : t.ink2 }}>{v.name}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
        </Sheet>

        <Section>
          <SectionHead title="Countdowns" right={String(events.length)} />
          {events.length === 0 ? <Empty>Nothing counting down.</Empty> : null}
          {events.map((e) => {
            const n = daysUntil(e.date, today);
            return (
              <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 11,
                paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: t.rule2 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14.5, color: t.ink }}>{e.name}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                    <Mono style={{ fontSize: 10.5 }}>{fmt(e.date)}</Mono>
                    <Chip text={e.source === 'calendar' ? 'Calendar' : 'Added'} />
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 19, fontWeight: '700', fontVariant: ['tabular-nums'],
                    color: n <= 14 ? t.accent : t.ink }}>{n}</Text>
                  <Mono style={{ fontSize: 8.5, letterSpacing: 1.2, textTransform: 'uppercase' }}>
                    {unit(n)}
                  </Mono>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${e.name}`}
                  hitSlop={6}
                  onPress={() => update((d) => { d.events = d.events.filter((x) => x.id !== e.id); })}>
                  <Text style={{ color: t.ink3, fontSize: 15 }}>✕</Text>
                </Pressable>
              </View>
            );
          })}

          <Button tone="ghost" title="+ Add a countdown" onPress={() => setAddingEvent(true)} />

          <Sheet open={addingEvent} title="Add a countdown" onClose={() => setAddingEvent(false)}>
            <Field value={newEvent.name} placeholder="What is it?" maxLength={40} autoFocus
              onChangeText={(v) => setNewEvent((p) => ({ ...p, name: v }))} />
            <DateButton
              title="When is it?"
              placeholder="Pick a date…"
              value={newEvent.date}
              onChange={(v) => setNewEvent((p) => ({ ...p, date: v }))}
            />
            <Button title="Add countdown" onPress={() => {
              if (!newEvent.name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(newEvent.date)) return;
              update((d) => {
                d.events.push({ id: uid('e'), name: newEvent.name.trim(), date: newEvent.date,
                  source: 'added' });
              });
              setAddingEvent(false);
              setNewEvent({ name: '', date: '' });
            }} />
          </Sheet>
          <Note>
            All-day entries in your calendar become countdowns automatically and never become tasks.
            Timed events stay where they are, on the day.
          </Note>
        </Section>
      </Body>
    </Screen>
  );
}

function TripCard({ trip, today, expanded, onToggle, onEdit, onBring }: {
  trip: Trip; today: Date; expanded: boolean; onToggle: () => void; onEdit: () => void;
  /** Bring lines in from the standing list. Asked for from the card, so the
   *  sheet it opens is the only one on the screen. */
  onBring: () => void;
}) {
  const t = useTheme();
  const { update } = useStore();
  const [openItem, setOpenItem] = useState<string | null>(null);
  /** Which heading has its composer open. Only ever one. */
  const [adding, setAdding] = useState<string | null>(null);
  /** Whether the line being typed asks how many, and the answer. A line you
   *  type has no entry on the standing list to say so for it, so it is said
   *  here, beside the box, the way a task says which session it is. */
  const [newQty, setNewQty] = useState({ on: false, amount: '' });
  const [heading, setHeading] = useState(false);
  /** The line being asked how many, held while the sheet is up. */
  const [howMany, setHowMany] = useState<{ id: string; text: string; amount: string } | null>(null);

  const cats = tripCats(trip);
  const drawn = tripOrdered(trip);
  const onDrop = useCallback((id: string, at: number, cat: string) => {
    update((d) => {
      const tr = d.trips.find((x) => x.id === trip.id);
      if (tr) placeTripItem(tr, id, at, cat);
    }, 'moving that');
  }, [update, trip.id]);
  // The same geometry the day's tasks use, because it is the same gesture.
  const drag = useListDrag({
    order: drawn.map((x) => ({ id: x.id, sec: x.cat })),
    sections: cats,
    onDrop,
  });

  const addCat = (name: string) => {
    update((d) => {
      const tr = d.trips.find((x) => x.id === trip.id);
      if (tr) addTripCat(tr, name);
    }, 'adding that heading');
    setHeading(false);
  };

  const a = daysUntil(trip.start, today);
  const b = daysUntil(trip.end, today);
  const here = a <= 0 && b >= 0;
  const total = b - a + 1;
  // Everything on a trip is something you are taking, so this is how much of
  // it is in the bag.
  const { need, done } = packCounts(trip);
  const left = need - done;
  const urgent = !here && a <= 7 && left > 0;

  /** Changing how many, or taking a line off the trip altogether. */
  const pick = (itemId: string, on: boolean, amount?: string) => update((d) => {
    const tr = d.trips.find((x) => x.id === trip.id);
    if (tr) pickPackItem(tr, itemId, on, amount);
  }, on ? 'saying how many' : 'leaving that behind');

  return (
    <View style={{ borderWidth: 1, borderRadius: radius.lg, padding: 13, gap: 10,
      borderColor: here ? t.hit : a <= 14 ? t.accentLine : t.rule }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 11 }}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <Text style={{ fontSize: 16.5, fontWeight: '700', color: t.ink }}>{trip.name}</Text>
            <Chip text={TRIP_TEMPLATES[trip.tplId]?.name ?? 'Trip'} />
          </View>
          <Mono style={{ fontSize: 11, marginTop: 2, color: t.ink2 }}>
            {`${fmt(trip.start)} – ${fmt(trip.end)}`}
          </Mono>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Edit ${trip.name}`}
          hitSlop={8}
          onPress={onEdit}
          style={{ paddingHorizontal: 2, alignSelf: 'flex-start' }}
        >
          <Glyph name="ellipsis" fallback="···" size={15} colour={t.ink3} />
        </Pressable>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 26, fontWeight: '700', letterSpacing: -1,
            fontVariant: ['tabular-nums'], color: here ? t.hit : a <= 14 ? t.accent : t.ink }}>
            {here ? 1 - a : a}
          </Text>
          <Mono style={{ fontSize: 9, letterSpacing: 1.3, textTransform: 'uppercase' }}>
            {here ? `of ${total}` : unit(a)}
          </Mono>
        </View>
      </View>

      <View style={{ height: 6, borderRadius: 3, backgroundColor: t.sunk, overflow: 'hidden' }}>
        <View style={{ height: '100%', borderRadius: 3, backgroundColor: t.hit,
          width: `${need ? (done / need) * 100 : 0}%` }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Mono style={{ fontSize: 10.5 }}>
          {need ? `${done} of ${need} packed` : 'nothing on it yet'}
        </Mono>
        <Mono style={{ fontSize: 10.5, color: urgent ? t.miss : t.ink3,
          fontWeight: urgent ? '700' : '400' }}>
          {urgent ? `${left} left, ${a === 0 ? 'you leave today' : `${a} ${unit(a)} to go`}`
            : `${need ? Math.round((done / need) * 100) : 0}%`}
        </Mono>
      </View>

      {/* The whole row opens and closes it, not just the few characters of the
          word. A target the size of its own label is a target you miss. */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={expanded ? `Hide ${trip.name}'s list` : `Show ${trip.name}'s list`}
        onPress={onToggle}
        hitSlop={10}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4,
          alignSelf: 'stretch' }}
      >
        <Glyph name={expanded ? 'chevron.down' : 'chevron.right'}
          fallback={expanded ? '▾' : '▸'} size={10} colour={t.accent} />
        <Text style={{ flex: 1, fontSize: 10.5, letterSpacing: 1.2, textTransform: 'uppercase',
          color: t.accent, fontWeight: '600' }}>
          Checklist
        </Text>
        <Mono style={{ fontSize: 10.5, color: t.ink3 }}>
          {need ? `${left} left` : 'empty'}
        </Mono>
      </Pressable>

      {expanded ? (
        <View>
          {trip.items.length === 0 ? (
            <Note>
              Nothing on it yet. Bring in what this trip wants from the standard list below, or
              type something under a heading of its own.
            </Note>
          ) : null}
          {cats.map((cat, ci) => {
            const items = drawn.filter((x) => x.cat === cat);
            const line = drag.lineIn(cat);
            // Something you are adding by hand is something you want: it
            // comes in chosen, or you would tick it the moment you wrote it.
            const add = (text: string) => {
              const amount = newQty.amount.trim().slice(0, AMOUNT_LIMIT);
              update((d) => {
                d.trips.find((x) => x.id === trip.id)?.items.push({
                  id: uid('c'), cat, text, done: false, need: true,
                  ...(newQty.on ? { qty: true } : {}),
                  ...(newQty.on && amount ? { amount } : {}),
                });
              }, 'adding that to the list');
              // The question stays on for the next line, because a run of
              // things you are counting tends to be a run; the answer does
              // not, because it was about that one.
              setNewQty((p) => ({ ...p, amount: '' }));
            };
            return (
              <View
                key={cat}
                style={{ paddingTop: 9 }}
                onLayout={(e) => drag.measureSection(cat, e.nativeEvent.layout.y)}
              >
                <TripHeading
                  trip={trip}
                  cat={cat}
                  first={ci === 0}
                  last={ci === cats.length - 1}
                  chosen={items.filter((x) => x.done).length}
                  total={items.length}
                />

                <View onLayout={(e) => drag.measureList(cat, e.nativeEvent.layout.y)}>
                  {items.map((it) => (
                    <TripRow
                      key={it.id}
                      trip={trip}
                      item={it}
                      open={openItem === it.id}
                      onOpen={() => setOpenItem(openItem === it.id ? null : it.id)}
                      onAmount={() => setHowMany({ id: it.id, text: it.text,
                        amount: it.amount ?? '' })}
                      onMeasure={(y, h) => drag.measureRow(it.id, y, h)}
                      onDragMove={(dy) => drag.onDragMove(it.id, dy)}
                      onDragEnd={(dy) => drag.onDragEnd(it.id, dy)}
                      dragging={drag.dragId === it.id}
                    />
                  ))}
                  {line !== null ? (
                    <View
                      pointerEvents="none"
                      style={{ position: 'absolute', left: 0, right: 0, top: line - 1, height: 2,
                        borderRadius: 1, backgroundColor: t.accent, zIndex: 20 }}
                    />
                  ) : null}
                </View>

                {adding === cat ? (
                  <Composer
                    placeholder={`Add to ${cat.toLowerCase()}…`}
                    limit={ITEM_LIMIT}
                    onAdd={add}
                    onDone={() => setAdding(null)}
                    hint={() => (newQty.on ? 'Return adds it, with how many'
                      : 'Return adds it and keeps going')}
                    beside={(
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <AskToggle
                          on={newQty.on}
                          what="this one"
                          onPress={() => setNewQty((p) => ({ on: !p.on, amount: '' }))}
                        />
                        {newQty.on ? (
                          <View style={{ width: 62 }}>
                            <Field
                              value={newQty.amount}
                              onChangeText={(v) => setNewQty((p) => ({ ...p, amount: v }))}
                              placeholder="how many"
                              maxLength={AMOUNT_LIMIT}
                              accessibilityLabel="How many"
                              style={{ paddingVertical: 6, fontSize: 12.5, textAlign: 'center' }}
                            />
                          </View>
                        ) : null}
                      </View>
                    )}
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Add to ${cat}`}
                    onPress={() => { setAdding(cat); setNewQty({ on: false, amount: '' }); }}
                    hitSlop={8}
                    style={{ paddingTop: 7, paddingBottom: 2 }}
                  >
                    <Text style={{ fontSize: 15, color: t.ink3, lineHeight: 18 }}>+</Text>
                  </Pressable>
                )}
              </View>
            );
          })}

          {/* A heading is a rarer thing to want than an item, so it asks for
              the room only once you have said you want one. */}
          {heading ? (
            <Composer
              placeholder="What to call it…"
              limit={28}
              onAdd={addCat}
              onDone={() => setHeading(false)}
              hint={() => 'A heading for this trip only'}
            />
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 12 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add a heading"
                onPress={() => setHeading(true)}
                hitSlop={8}
              >
                <Mono style={{ fontSize: 10.5, letterSpacing: 1, textTransform: 'uppercase',
                  color: t.ink3 }}>+ Heading</Mono>
              </Pressable>
              {/* The only way anything gets onto a trip, besides typing it. */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Bring lines into ${trip.name} from the standard list`}
                onPress={onBring}
                hitSlop={8}
              >
                <Mono style={{ fontSize: 10.5, letterSpacing: 1, textTransform: 'uppercase',
                  color: t.accent }}>↓ Standard list</Mono>
              </Pressable>
            </View>
          )}
        </View>
      ) : null}

      <Sheet
        open={howMany !== null}
        title={howMany ? `How many ${howMany.text.toLowerCase()}?` : 'How many?'}
        onClose={() => setHowMany(null)}
        footer={howMany ? (
          <>
            <View style={{ flex: 1 }}>
              <Button
                tone="ghost"
                title="Clear"
                onPress={() => { pick(howMany.id, true, ''); setHowMany(null); }}
              />
            </View>
            <Button
              title="Save"
              onPress={() => { pick(howMany.id, true, howMany.amount); setHowMany(null); }}
            />
          </>
        ) : null}
      >
        {howMany ? (
          <>
            <Field
              value={howMany.amount}
              onChangeText={(v) => setHowMany((p) => (p ? { ...p, amount: v } : p))}
              placeholder="3, or 2 pairs…"
              maxLength={AMOUNT_LIMIT}
              autoFocus
              returnKeyType="done"
              accessibilityLabel={`How many ${howMany.text}`}
              onSubmitEditing={(e) => {
                pick(howMany.id, true, e.nativeEvent?.text ?? howMany.amount);
                setHowMany(null);
              }}
            />
            <Note>
              However you want to count it. It travels with this trip and nothing else, so one
              trip asking for three and another for six is two answers, not an argument.
            </Note>
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

/** One heading on a trip's checklist: what it is called, what is left under
 *  it, and the two things you can do to it that a day's headings cannot have
 *  done to them — because a day's headings belong to the week's shape, and
 *  these belong to this trip alone. */
function TripHeading({ trip, cat, first, last, chosen, total }: {
  trip: Trip; cat: string; first: boolean; last: boolean;
  /** How many under this heading are packed, out of how many there are. */
  chosen: number; total: number;
}) {
  const t = useTheme();
  const { update } = useStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(cat);

  /** `said` is what the box itself holds: Return accepts the keyboard's
   *  correction into the box before it reports Return, and the change reaches
   *  here afterwards, if at all. What the box says wins over what we remember.
   */
  const commit = (said?: string) => {
    const next = (said ?? draft).trim();
    setEditing(false);
    if (!next || next === cat) return;
    update((d) => {
      const tr = d.trips.find((x) => x.id === trip.id);
      if (tr) renameTripCat(tr, cat, next);
    }, 'renaming that heading');
  };

  const step = (dir: -1 | 1) => update((d) => {
    const tr = d.trips.find((x) => x.id === trip.id);
    if (tr) moveTripCat(tr, cat, dir);
  }, 'moving that heading');

  const arrow = (dir: -1 | 1, off: boolean) => (
    <Pressable
      onPress={() => !off && step(dir)}
      disabled={off}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`Move ${cat} ${dir === -1 ? 'up' : 'down'}`}
      style={{ paddingHorizontal: 3, opacity: off ? 0.25 : 1 }}
    >
      <Text style={{ fontSize: 11, color: t.ink2, lineHeight: 13 }}>{dir === -1 ? '↑' : '↓'}</Text>
    </Pressable>
  );

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6,
      borderBottomWidth: 1, borderBottomColor: t.rule, paddingBottom: 4 }}>
      {editing ? (
        <Field
          value={draft}
          onChangeText={setDraft}
          onBlur={() => commit()}
          onSubmitEditing={(e) => commit(e.nativeEvent?.text)}
          autoFocus
          maxLength={28}
          accessibilityLabel={`Rename ${cat}`}
          style={{ paddingVertical: 2, fontSize: 12.5, letterSpacing: 1.1,
            textTransform: 'uppercase', fontWeight: '700' }}
        />
      ) : (
        <Pressable
          onPress={() => { setDraft(cat); setEditing(true); }}
          accessibilityRole="button"
          accessibilityLabel={`Rename ${cat}`}
          style={{ flex: 1 }}
        >
          <Mono style={{ fontSize: 10, letterSpacing: 1.3, textTransform: 'uppercase',
            color: t.ink2, fontWeight: '700' }}>{cat}</Mono>
        </Pressable>
      )}
      {editing ? null : (
        <>
          <Mono style={{ fontSize: 10 }}>{`${chosen}/${total}`}</Mono>
          {arrow(-1, first)}
          {arrow(1, last)}
          <Pressable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Remove the heading ${cat}`}
            onPress={() => Alert.alert(
              `Remove ${cat}?`,
              total
                ? `The ${total} thing${total === 1 ? '' : 's'} under it move to the heading above.`
                : 'The heading goes; there is nothing under it.',
              [{ text: 'Cancel', style: 'cancel' },
               {
                 text: 'Remove',
                 style: 'destructive',
                 onPress: () => update((d) => {
                   const tr = d.trips.find((x) => x.id === trip.id);
                   if (tr) removeTripCat(tr, cat);
                 }, 'removing that heading'),
               }],
            )}
          >
            <Text style={{ color: t.ink3, fontSize: 13 }}>✕</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

/** One thing to do before you go. A task in everything but name, so it behaves
 *  like one: held and dragged by the grip, renamed by its name, and opened for
 *  a note or to be got rid of. */
function TripRow({ trip, item, open, onOpen, onAmount, onMeasure, onDragMove, onDragEnd,
  dragging }: {
  trip: Trip; item: TripItem; open: boolean; onOpen: () => void;
  /** Change how many, for a line that asks. */
  onAmount: () => void;
  onMeasure: (y: number, h: number) => void;
  onDragMove: (dy: number) => void;
  onDragEnd: (dy: number) => void;
  dragging: boolean;
}) {
  const t = useTheme();
  const { update } = useStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [note, setNote] = useState(item.note ?? '');
  const lift = useSharedValue(0);
  const told = useSharedValue(0);

  const onItem = (fn: (x: TripItem) => void, label: string) => update((d) => {
    const x = d.trips.find((y) => y.id === trip.id)?.items.find((y) => y.id === item.id);
    if (x) fn(x);
  }, label);

  /** `said` is what the box itself holds: Return accepts the keyboard's
   *  correction into the box before it reports Return, and the change reaches
   *  here afterwards, if at all. What the box says wins over what we remember.
   */
  const commit = (said?: string) => {
    const next = (said ?? draft).trim().slice(0, 120);
    setEditing(false);
    if (next && next !== item.text) onItem((x) => { x.text = next; }, 'renaming that');
  };

  const saveNote = () => {
    const next = note.trim().slice(0, NOTE_LIMIT);
    if (next === (item.note ?? '')) return;
    onItem((x) => { if (next) x.note = next; else delete x.note; },
      next ? 'writing that note' : 'clearing that note');
  };
  const save = useRef(saveNote);
  save.current = saveNote;
  useEffect(() => { if (!open) save.current(); }, [open]);
  useEffect(() => { setNote(item.note ?? ''); }, [item.note]);

  const pan = useMemo(
    () => Gesture.Pan()
      .activateAfterLongPress(220)
      .onStart((e) => { told.value = e.translationY; runOnJS(onDragMove)(e.translationY); })
      .onUpdate((e) => {
        lift.value = e.translationY;
        if (Math.abs(e.translationY - told.value) < 6) return;
        told.value = e.translationY;
        runOnJS(onDragMove)(e.translationY);
      })
      .onEnd((e) => { runOnJS(onDragEnd)(e.translationY); lift.value = 0; })
      .onFinalize(() => { lift.value = 0; }),
    [lift, told, onDragMove, onDragEnd],
  );
  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }] }));

  return (
    <Animated.View
      onLayout={(e) => onMeasure(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
      style={[{ borderBottomWidth: 1, borderBottomColor: t.rule2, paddingVertical: 6,
        zIndex: dragging ? 10 : 0,
        backgroundColor: dragging ? t.sheet2 : 'transparent',
        borderRadius: dragging ? radius.md : 0 }, lifted]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <GestureDetector gesture={pan}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Hold to move ${item.text}`}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={{ color: dragging ? t.accent : t.ink3, fontSize: 15, lineHeight: 18,
              paddingHorizontal: 3 }}>⠿</Text>
          </View>
        </GestureDetector>
        {/* Everything on a trip is something you are taking, so the only
            question a line has left is whether it is packed or arranged. */}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.done }}
          accessibilityLabel={item.text}
          hitSlop={6}
          onPress={() => onItem((x) => { x.done = !x.done; },
            item.done ? 'unticking that' : 'ticking that off')}
        >
          <Tick on={item.done} />
        </Pressable>
        {editing ? (
          <Field
            value={draft}
            onChangeText={setDraft}
            onBlur={() => commit()}
            onSubmitEditing={(e) => commit(e.nativeEvent?.text)}
            returnKeyType="done"
            autoFocus
            maxLength={120}
            accessibilityLabel="What it is"
          />
        ) : (
          <Pressable
            onPress={() => { setDraft(item.text); setEditing(true); }}
            accessibilityRole="button"
            accessibilityLabel={`Rename ${item.text}`}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Text style={{ flexShrink: 1, fontSize: 13.5, color: item.done ? t.ink3 : t.ink,
              textDecorationLine: item.done ? 'line-through' : 'none' }}>{item.text}</Text>
            {item.note ? (
              <View
                accessibilityLabel="Has a note"
                style={{ width: 5, height: 5, borderRadius: 3,
                  backgroundColor: item.done ? t.ink3 : t.accent }}
              />
            ) : null}
          </Pressable>
        )}
        {/* How many, where it is set and where it is changed. A line that asks
            and has not been answered says so rather than sitting there blank
            with the number living somewhere else. */}
        {!editing && item.qty ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.amount
              ? `${item.amount} ${item.text}. Change how many.`
              : `Say how many ${item.text}`}
            hitSlop={6}
            onPress={onAmount}
            style={{ borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8,
              paddingVertical: 2, minWidth: 34, alignItems: 'center',
              borderColor: item.amount ? t.accent : t.rule,
              backgroundColor: item.amount ? t.accentSoft : 'transparent' }}
          >
            <Mono style={{ fontSize: 11, fontWeight: '700',
              color: item.amount ? t.accent : t.ink3 }}>
              {item.amount || '#'}
            </Mono>
          </Pressable>
        ) : null}
        {editing ? null : (
          <Pressable onPress={onOpen} hitSlop={8} accessibilityRole="button"
            accessibilityLabel={open ? `Close options for ${item.text}` : `Options for ${item.text}`}
            style={{ paddingHorizontal: 2 }}>
            <Glyph name={open ? 'chevron.up' : 'ellipsis'} fallback={open ? '⌃' : '···'}
              size={15} colour={open ? t.accent : t.ink3} />
          </Pressable>
        )}
      </View>

      {open ? (
        <View style={{ gap: 7, paddingTop: 9 }}>
          {/* Whether this line asks how many, for a line that was typed
              rather than brought in — and for one that was, if the answer
              turned out to matter after all. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <Mono style={{ flex: 1, letterSpacing: 1, textTransform: 'uppercase', fontSize: 10 }}>
              {item.qty ? 'Asks how many' : 'Does not ask how many'}
            </Mono>
            <AskToggle
              on={Boolean(item.qty)}
              what={item.text}
              onPress={() => update((d) => {
                const tr = d.trips.find((y) => y.id === trip.id);
                if (tr) askOnTrip(tr, item.id, !item.qty);
              }, item.qty ? 'not asking how many' : 'asking how many')}
            />
            {item.qty ? (
              <Button tone="ghost" title={item.amount || 'How many'} onPress={onAmount} />
            ) : null}
          </View>
          <Mono style={{ letterSpacing: 1, textTransform: 'uppercase', fontSize: 10 }}>Notes</Mono>
          <Field
            value={note}
            onChangeText={setNote}
            onBlur={saveNote}
            placeholder="Anything that does not fit in the name…"
            multiline
            maxLength={NOTE_LIMIT}
            accessibilityLabel={`Notes for ${item.text}`}
            style={{ minHeight: 76, textAlignVertical: 'top', paddingTop: 10, lineHeight: 19 }}
          />
          <Button
            tone="ghost"
            title="Delete"
            onPress={() => Alert.alert(
              'Delete this?',
              `"${item.text}" comes off the checklist. Undo puts it back.`,
              [{ text: 'Cancel', style: 'cancel' },
               {
                 text: 'Delete',
                 style: 'destructive',
                 onPress: () => update((d) => {
                   const tr = d.trips.find((y) => y.id === trip.id);
                   if (tr) tr.items = tr.items.filter((y) => y.id !== item.id);
                 }, 'deleting that'),
               }],
            )}
          />
        </View>
      ) : null}
    </Animated.View>
  );
}

/** Bringing lines from the standing list onto one trip.
 *
 *  Line by line rather than heading by heading: a heading is where something
 *  is filed, not a thing you take. What is already on the trip says so and
 *  cannot be taken twice.
 *
 *  A line that asks how many asks it here, in the row, as you tick it. It used
 *  to be a sheet of its own opened over this one, and a sheet over a sheet on
 *  iOS leaves something invisible behind that catches every tap afterwards. */
function BringIn({ tripId, rows, onClose, onBring }: {
  tripId: string | null;
  rows: { name: string; items: { text: string; qty?: boolean; had: boolean }[] }[];
  onClose: () => void;
  onBring: (picks: PackPick[]) => void;
}) {
  const t = useTheme();
  /** What is ticked, by heading and line, with how many where it was asked. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const open = tripId !== null;

  // A fresh sheet every time it is opened for a trip, rather than last time's
  // ticks still sitting there against a list that may have changed.
  useEffect(() => { if (open) setPicked({}); }, [open, tripId]);

  const key = (cat: string, text: string) => `${cat}\u0000${text}`;
  const on = (cat: string, text: string) => key(cat, text) in picked;
  const toggle = (cat: string, text: string) => setPicked((p) => {
    const k = key(cat, text);
    if (k in p) { const { [k]: _gone, ...rest } = p; return rest; }
    return { ...p, [k]: '' };
  });

  const picks: PackPick[] = Object.entries(picked).map(([k, amount]) => {
    const [cat, text] = k.split('\u0000');
    const qty = rows.find((g) => g.name === cat)?.items.find((x) => x.text === text)?.qty;
    return { cat, text, ...(qty ? { qty: true } : {}), ...(amount ? { amount } : {}) };
  });
  const count = picks.length;

  return (
    <Sheet
      open={open}
      title="Bring in from the standard list"
      onClose={onClose}
      footer={(
        <>
          <View style={{ flex: 1 }}>
            <Button tone="ghost" title="None" disabled={!count}
              onPress={() => setPicked({})} />
          </View>
          <Button
            title={count ? `Bring ${count}` : 'Bring'}
            disabled={!count}
            onPress={() => onBring(picks)}
          />
        </>
      )}
    >
      <Note>
        Only what you tick. A trip is what you decided to take, so nothing arrives on it by
        itself — and a line already on this trip cannot come twice.
      </Note>
      {rows.length === 0 ? <Empty>Nothing on the standard list yet.</Empty> : null}
      {rows.map((g) => {
        const free = g.items.filter((x) => !x.had);
        const allOn = free.length > 0 && free.every((x) => on(g.name, x.text));
        return (
          <View key={g.name} style={{ gap: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9,
              borderBottomWidth: 1, borderBottomColor: t.rule, paddingBottom: 4 }}>
              <Mono style={{ flex: 1, fontSize: 11.5, letterSpacing: 1.1,
                textTransform: 'uppercase', fontWeight: '700', color: t.ink2 }}>{g.name}</Mono>
              {free.length ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={allOn ? `Untick all of ${g.name}` : `Tick all of ${g.name}`}
                  hitSlop={8}
                  onPress={() => setPicked((p) => {
                    const next = { ...p };
                    for (const x of free) {
                      if (allOn) delete next[key(g.name, x.text)];
                      else if (!(key(g.name, x.text) in next)) next[key(g.name, x.text)] = '';
                    }
                    return next;
                  })}
                >
                  <Mono style={{ fontSize: 10, letterSpacing: 0.8, textTransform: 'uppercase',
                    color: t.accent, fontWeight: '700' }}>{allOn ? 'none' : 'all'}</Mono>
                </Pressable>
              ) : null}
            </View>
            {g.items.map((it) => {
              const ticked = on(g.name, it.text);
              return (
                <View key={it.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 9,
                  opacity: it.had ? 0.4 : 1 }}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: ticked || it.had, disabled: it.had }}
                    accessibilityLabel={it.had ? `${it.text} is already on this trip` : it.text}
                    disabled={it.had}
                    hitSlop={6}
                    onPress={() => toggle(g.name, it.text)}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9,
                      paddingVertical: 4 }}
                  >
                    <Tick on={ticked || it.had} tone={it.had ? 'hit' : 'accent'} />
                    <Text style={{ flex: 1, fontSize: 14, color: it.had ? t.ink3 : t.ink }}>
                      {it.text}
                    </Text>
                  </Pressable>
                  {/* How many, asked where it is ticked rather than in a sheet
                      of its own over the top of this one. */}
                  {it.qty && ticked && !it.had ? (
                    <View style={{ width: 74 }}>
                      <Field
                        value={picked[key(g.name, it.text)] ?? ''}
                        onChangeText={(v) => setPicked((p) => ({ ...p, [key(g.name, it.text)]: v }))}
                        placeholder="how many"
                        maxLength={AMOUNT_LIMIT}
                        accessibilityLabel={`How many ${it.text}`}
                        style={{ paddingVertical: 5, fontSize: 12.5, textAlign: 'center' }}
                      />
                    </View>
                  ) : null}
                  {it.had ? (
                    <Mono style={{ fontSize: 10, letterSpacing: 0.8,
                      textTransform: 'uppercase' }}>on it</Mono>
                  ) : null}
                </View>
              );
            })}
            {g.items.length === 0 ? <Note>Nothing under this heading.</Note> : null}
          </View>
        );
      })}
    </Sheet>
  );
}
