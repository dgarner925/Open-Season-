/**
 * The one state On the Water is about.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS IS A HOOK AND NOT A LINE
 *
 * There are two sources for "the reader's state" and they are not the same:
 *
 *   profiles.resident_state_id   where they said they live. Decides resident
 *                                versus nonresident, and licences.
 *   browseState                  the state they are looking at right now.
 *
 * The order is: what you said, else what you are browsing. That single
 * expression --
 *
 *   states.find((st) => st.id === profile?.resident_state_id)?.code
 *     ?? browseCode ?? null
 *
 * -- was copied into four On the Water screens. Gating on the wrong one of
 * these two has already shipped a bug in this app (a whole mode rendered live
 * and unreachable), and four copies of a rule is four chances to fix three of
 * them. So it lives here once, and every screen that needs a state asks.
 *
 * Returns the row as well as the code, because the licence banner needs
 * `states.license_url` -- it used to hardcode Georgia's renewal page for all
 * fifty -- and a screen that has the code but not the row goes looking for it
 * a second time with a second copy of the same `find`.
 */
import { useMemo } from 'react';
import { useActiveStates } from '@/features/reference/queries';
import { useBrowseStateCode } from '@/lib/browseState';
import { useAuth } from '@/providers/AuthProvider';
import type { StateRow } from '@/lib/database.types';

export function useOtwStateCode(): {
  /** Two-letter code, or null when nobody has said and nothing is browsed. */
  code: string | null;
  /** The display name, or '' -- never the bare code dressed up as a name. */
  name: string;
  /** The full row, for license_url and anything else keyed to the state. */
  row: StateRow | null;
  /** True while the state list is still loading, so '' is not yet a verdict. */
  loading: boolean;
} {
  const { profile } = useAuth();
  const { code: browseCode } = useBrowseStateCode();
  const { data: states = [], isPending } = useActiveStates();

  return useMemo(() => {
    const code =
      states.find((st) => st.id === profile?.resident_state_id)?.code ?? browseCode ?? null;
    const row = states.find((st) => st.code === code) ?? null;
    return { code, name: row?.name ?? code ?? '', row, loading: isPending };
  }, [states, profile?.resident_state_id, browseCode, isPending]);
}
