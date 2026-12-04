/**
 * Choosing which gauge On the Water reads.
 *
 * ---------------------------------------------------------------------------
 * IT USED TO BE EIGHT ROWS, ALL IN GEORGIA
 *
 * The old version of this screen said: "Eight gauges, all verified against
 * the USGS site service, so this is a list rather than a search. A search box
 * over eight rows would be furniture; when the list outgrows the screen
 * (other states, Phase 3's `waters.usgs_site_no`) it earns one."
 *
 * It has outgrown the screen. The catalogue now covers every state, so the
 * search box is here, and the list is organised the way the question is
 * actually asked: your own state first and already visible, everything else
 * behind a word you type.
 *
 * ---------------------------------------------------------------------------
 * A CHOICE IS MADE FOR A STATE, NOT FOR THE APP
 *
 * setGaugeSiteNo takes the state the person was looking at when they tapped.
 * Somebody who fishes two states gets an answer in each rather than re-picking
 * every time they cross the line -- and picking another state's river while
 * your chip says Tennessee is allowed, because "when I'm looking at
 * Tennessee, show me this" is a real thing to want.
 *
 * ---------------------------------------------------------------------------
 * THE ROWS SAY WHAT EACH GAUGE CANNOT DO
 *
 * Two of the facts about a gauge change what the Today card is able to tell
 * you, and both are invisible until you have already picked it:
 *
 *   No temperature sensor  -> the "water 52°F" clause disappears.
 *   No wadeable threshold  -> the headline will never say "fishable". It
 *                             reports the flow and stops, because a verdict
 *                             needs a number to judge against and nobody has
 *                             set one for that gauge. Only Buford Dam
 *                             Tailwater has one.
 *
 * Saying so here is the difference between a feature that looks broken on
 * nearly every option and one that is honest about what it knows. The
 * alternative -- inventing thresholds so every row produces a confident word
 * -- is the defect this whole feature is written against.
 */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WavyRule } from '@/components/otw/WavyRule';
import { GAUGES, gaugesForState, type Gauge } from '@/features/otw/gauges';
import { useOtwStateCode } from '@/features/otw/useOtwStateCode';
import { setGaugeSiteNo, useGaugeSiteNo } from '@/lib/otwGauge';
import { otwLang } from '@/theme/otwTokens';

const { color, space, type } = otwLang;

/** How many search hits to draw. Past this, a narrower word is the answer. */
const HIT_CAP = 40;

/** The limits worth knowing before you pick, or null when there are none. */
function caveat(gauge: Gauge): string | null {
  const parts: string[] = [];
  if (!gauge.reportsWaterTemp) parts.push('no water temperature');
  if (gauge.wadeableMax === null) parts.push('flow only, no wadeable guidance set');
  return parts.length ? parts.join(' · ') : null;
}

/**
 * Matching is over the words a person would actually type: the river, the
 * town in the station name, and the state code. Case and punctuation folded,
 * every term required -- "yellowstone mt" should find one gauge and not
 * every river in Montana.
 */
function matches(gauge: Gauge, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const hay = `${gauge.name} ${gauge.waterName} ${gauge.note} ${gauge.stateCode}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function GaugeRow({
  gauge,
  selected,
  showState,
  disabled = false,
  onPress,
}: {
  gauge: Gauge;
  selected: boolean;
  showState: boolean;
  /** No state is set, so there is nothing to file a choice under. */
  disabled?: boolean;
  onPress: () => void;
}) {
  const note = caveat(gauge);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={`${gauge.name}${showState ? `, ${gauge.stateCode}` : ''}. ${gauge.note}.${note ? ` ${note}.` : ''}`}
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        disabled && styles.rowDisabled,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={styles.rowBody}>
        <Text style={[styles.rowTitle, selected && styles.rowTitleSelected]}>
          {gauge.name}
          {showState ? <Text style={styles.rowState}>  {gauge.stateCode}</Text> : null}
        </Text>
        <Text style={styles.rowNote}>{gauge.note}</Text>
        {note ? <Text style={styles.rowCaveat}>{note}</Text> : null}
      </View>
      {selected ? <Text style={styles.check}>✓</Text> : null}
    </Pressable>
  );
}

export default function OtwGaugePicker() {
  const router = useRouter();
  const { code: stateCode, name: stateName } = useOtwStateCode();
  const { siteNo, chosen } = useGaugeSiteNo(stateCode);
  const [query, setQuery] = useState('');

  const terms = useMemo(
    () => query.toLowerCase().split(/[^a-z0-9]+/i).filter(Boolean),
    [query],
  );

  const home = useMemo(() => gaugesForState(stateCode), [stateCode]);
  const hits = useMemo(
    () => (terms.length ? GAUGES.filter((g) => matches(g, terms)) : []),
    [terms],
  );

  // A choice is filed against a state, so with no state there is nowhere to
  // put one. Rows go inert and say why, rather than accepting a tap that the
  // store would silently drop.
  const canPick = !!stateCode;

  const pick = (gauge: Gauge) => {
    // Written before navigating: the listener set updates the Home's card in
    // the same tick, so going back shows the new gauge already chosen rather
    // than the old one for a frame.
    //
    // Filed under the state the screen is about, NOT under the gauge's own
    // state. Picking a Georgia tailwater while reading Tennessee means "show
    // me this when I'm looking at Tennessee", and filing it under GA would
    // quietly discard the choice.
    void setGaugeSiteNo(stateCode, gauge.siteNo);
    router.back();
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.label}>ON THE WATER</Text>
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button">
            <Text style={styles.close}>Done</Text>
          </Pressable>
        </View>

        <Text style={styles.title}>Choose a gauge</Text>
        <Text style={styles.blurb}>
          Readings come from the U.S. Geological Survey, updated about every fifteen minutes.
        </Text>

        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="River, town or state"
          placeholderTextColor={color.dim}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel="Search gauges by river, town or state"
          style={styles.search}
        />

        <WavyRule tone="brass" style={styles.rule} />

        {!canPick ? (
          <Text style={styles.hint}>
            Set a state on the Home screen first — a gauge is remembered per state, so there is
            nowhere to keep this one yet.
          </Text>
        ) : null}

        {terms.length > 0 ? (
          <>
            <Text style={styles.sectionLabel}>
              {hits.length === 0
                ? 'NO MATCHES'
                : `${hits.length} ${hits.length === 1 ? 'MATCH' : 'MATCHES'}`}
            </Text>
            {hits.slice(0, HIT_CAP).map((gauge) => (
              <GaugeRow
                key={gauge.siteNo}
                gauge={gauge}
                selected={gauge.siteNo === siteNo}
                showState
                disabled={!canPick}
                onPress={() => pick(gauge)}
              />
            ))}
            {hits.length > HIT_CAP ? (
              <Text style={styles.footnote}>
                {hits.length - HIT_CAP} more match. Add the town or the state to narrow it.
              </Text>
            ) : null}
          </>
        ) : (
          <>
            <Text style={styles.sectionLabel}>
              {stateName ? stateName.toUpperCase() : 'NO STATE SET'}
            </Text>
            {/*
              Says which of the two it is. A tick beside a row you never
              tapped reads as a choice you made, and the honest version --
              "this is the default until you pick" -- is also the one that
              tells somebody the tick is theirs to move.
            */}
            {home.length > 0 && !chosen ? (
              <Text style={styles.hint}>
                Nobody has picked one here yet, so the state's default is being read. Tap any row
                to keep it for {stateName || 'this state'}.
              </Text>
            ) : null}
            {home.length > 0 ? (
              home.map((gauge) => (
                <GaugeRow
                  key={gauge.siteNo}
                  gauge={gauge}
                  selected={gauge.siteNo === siteNo}
                  showState={false}
                  disabled={!canPick}
                  onPress={() => pick(gauge)}
                />
              ))
            ) : (
              <Text style={styles.empty}>
                {stateName
                  ? `No gauge in the catalogue for ${stateName} yet. Search for a river anywhere in the country.`
                  : 'Pick a state on the Home screen, or search for a river.'}
              </Text>
            )}
            <Text style={styles.footnote}>
              Fishing somewhere else? Search above — every state is in here.
            </Text>
          </>
        )}

        <Text style={styles.footnote}>
          Wadeable guidance is editorial, not a safety ruling. Judge the water in front of you.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.gutter, paddingTop: space.gutter, paddingBottom: space.x38 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: {
    fontFamily: type.uiMedium,
    fontSize: type.size.micro,
    letterSpacing: type.microTracking,
    color: color.dim,
  },
  close: { fontFamily: type.uiMedium, fontSize: 15, color: color.brassText },

  title: { fontFamily: type.otwDisplay, fontSize: 33, color: color.ink, marginTop: space.x8 },
  blurb: {
    fontFamily: type.ui,
    fontSize: type.size.body,
    lineHeight: 23,
    color: color.muted,
    marginTop: space.x8,
  },
  search: {
    marginTop: space.x16,
    paddingHorizontal: space.x12,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: color.hair,
    backgroundColor: color.tile,
    fontFamily: type.ui,
    fontSize: 15.5,
    color: color.ink,
  },
  rule: { marginTop: space.x16, marginBottom: space.x8 },

  sectionLabel: {
    fontFamily: type.uiMedium,
    fontSize: type.size.micro,
    letterSpacing: type.microTracking,
    color: color.dim,
    marginBottom: space.x8,
  },
  hint: {
    fontFamily: type.ui,
    fontSize: 13,
    lineHeight: 19,
    color: color.muted,
    marginBottom: space.x12,
  },
  empty: {
    fontFamily: type.ui,
    fontSize: 14.5,
    lineHeight: 21,
    color: color.muted,
    paddingVertical: space.x8,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x12,
    paddingVertical: space.x12,
    paddingHorizontal: space.x12,
    borderRadius: 12,
    borderBottomWidth: 1,
    borderBottomColor: color.hair,
  },
  // The chosen row takes the faint river tile rather than a border, so the
  // list keeps one rhythm and the selection is a surface and not an outline.
  rowSelected: { backgroundColor: color.tile, borderBottomColor: 'transparent' },
  rowPressed: { opacity: 0.65 },
  rowDisabled: { opacity: 0.45 },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: type.uiSemiBold, fontSize: 15.5, color: color.ink },
  rowTitleSelected: { color: color.river },
  rowState: { fontFamily: type.uiMedium, fontSize: 12.5, color: color.dim },
  rowNote: { fontFamily: type.ui, fontSize: 13, lineHeight: 18, color: color.muted },
  rowCaveat: {
    fontFamily: type.uiMedium,
    fontSize: 11.5,
    lineHeight: 16,
    color: color.brassText,
    marginTop: 1,
  },
  check: { fontFamily: type.uiSemiBold, fontSize: 17, color: color.river },

  footnote: {
    fontFamily: type.ui,
    fontSize: 12.5,
    lineHeight: 18,
    color: color.dim,
    marginTop: space.section,
  },
});
