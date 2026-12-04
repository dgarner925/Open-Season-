/**
 * Which gauge On the Water is reading, stored on the device.
 *
 * The same shape as browseState.ts, for the same reasons: one value, a
 * listener set so every mounted screen updates together, and writes that can
 * fail without the UI lying about what it is showing. AsyncStorage throws on
 * devices with no writable storage, and a storage failure must never be why
 * someone cannot see a river's flow -- the in-memory value carries the
 * session and the app simply forgets by the next launch.
 *
 * Device-local on purpose, like the browse state. It is a note about what
 * this phone is looking at, not a fact about the account. When fishing gets a
 * follow model (Phase 3's `user_waters`) the followed water becomes the real
 * statement and this stays a convenience.
 *
 * ---------------------------------------------------------------------------
 * ONE CHOICE PER STATE, AND NO DEFAULT STORED AT ALL
 *
 * v1 held a single site number for the whole app, and the fallback when it
 * was empty was Buford Dam Tailwater -- so every phone in the country opened
 * on the Chattahoochee. The header chip would say "Montana" and the headline
 * under it "The Hooch is fishable."
 *
 * So two changes. The map is keyed BY STATE, because somebody who fishes
 * Georgia and Tennessee has a different answer in each and a single slot
 * makes them re-pick every time they cross the line. And an empty map means
 * NOTHING CHOSEN rather than "chose the default": the state's own default
 * (defaultSiteNoForState) is computed at read time, so a person who never
 * opens the picker still gets a river in the state they are reading about,
 * and the day a gauge is added to their state they get it without having to
 * clear anything.
 *
 * A stored site number is validated against GAUGES on read. A build that
 * drops a gauge would otherwise leave a phone pinned to a site number nothing
 * can resolve, and the card would show an empty gauge forever with no way
 * back; an unrecognised value is discarded instead.
 *
 * A choice is NOT required to be in the state it is filed under. Picking a
 * Georgia tailwater while the chip says Tennessee is a legitimate thing to
 * want -- it means "when I am looking at Tennessee, show me this" -- and the
 * picker lets you scroll to any state, so the store honours it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { effectiveSiteNo, gaugeFor } from '@/features/otw/gauges';

const KEY = 'os.otw.gauge.v2';
/** v1: one bare site number, no state. Every gauge then was in Georgia. */
const KEY_V1 = 'os.otw.gauge.v1';
const V1_STATE = 'GA';

/** stateCode -> siteNo. Only states somebody has actually picked for. */
type Choices = Record<string, string>;

/** undefined = not read from disk yet. */
let cached: Choices | undefined;
const listeners = new Set<(choices: Choices) => void>();

function normalise(raw: unknown): Choices {
  if (!raw || typeof raw !== 'object') return {};
  const out: Choices = {};
  for (const [state, siteNo] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof siteNo !== 'string') continue;
    if (!gaugeFor(siteNo)) continue;
    out[state.toUpperCase()] = siteNo;
  }
  return out;
}

export async function loadGaugeChoices(): Promise<Choices> {
  if (cached !== undefined) return cached;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      cached = normalise(JSON.parse(raw));
      return cached;
    }
    // Carry a v1 choice forward rather than discarding it. Anyone who opened
    // the old picker was choosing among Georgia gauges, so Georgia is where
    // that choice belongs; it is not written back here, because a migration
    // that needs a successful write to be correct fails on the devices this
    // file exists to tolerate. The next pick persists v2 and the v1 key then
    // stops being read for that state.
    const legacy = await AsyncStorage.getItem(KEY_V1);
    cached = legacy && gaugeFor(legacy) ? { [V1_STATE]: legacy } : {};
  } catch {
    cached = {};
  }
  return cached;
}

/**
 * Remember a gauge for one state.
 *
 * Takes the state explicitly rather than reading it from a provider: the
 * picker knows which state the person was looking at when they tapped, and a
 * store that re-derives it could file the choice under a state that changed
 * between the tap and the write.
 */
export async function setGaugeSiteNo(stateCode: string | null | undefined, siteNo: string): Promise<void> {
  if (!gaugeFor(siteNo)) return;
  const state = (stateCode ?? '').toUpperCase();
  if (!state) return;
  const next = { ...(cached ?? {}), [state]: siteNo };
  cached = next;
  // Screens first; persistence can fail without the card showing the wrong
  // gauge for the rest of the session.
  for (const listener of listeners) listener(next);
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* session-only, by design */
  }
}

/**
 * The gauge to read for one state: what was chosen there, else that state's
 * default, else nothing.
 *
 * `siteNo` CAN BE NULL, and a caller that treats null as "show the default"
 * has reintroduced the bug this file is about. Null means the catalogue has
 * no gauge in that state -- or that no state is known yet -- and the honest
 * screen for that is an invitation to pick one, not another state's river.
 *
 * `loading` is true only for the first tick of the first screen that asks.
 * The state's default is returned meanwhile, so the card has a gauge to draw
 * rather than a hole, and because for everyone who has never opened the
 * picker that default is also the final answer.
 */
export function useGaugeSiteNo(stateCode: string | null | undefined): {
  siteNo: string | null;
  /** True when this came from the picker rather than from the state. */
  chosen: boolean;
  loading: boolean;
} {
  const [choices, setChoices] = useState<Choices>(cached ?? {});
  const [loading, setLoading] = useState(cached === undefined);

  useEffect(() => {
    let active = true;
    if (cached === undefined) {
      loadGaugeChoices().then((value) => {
        if (!active) return;
        setChoices(value);
        setLoading(false);
      });
    }
    listeners.add(setChoices);
    return () => {
      active = false;
      listeners.delete(setChoices);
    };
  }, []);

  return useMemo(() => {
    const state = (stateCode ?? '').toUpperCase();
    const siteNo = effectiveSiteNo(choices, state);
    return {
      siteNo,
      chosen: !!siteNo && choices[state] === siteNo,
      loading,
    };
  }, [choices, stateCode, loading]);
}
