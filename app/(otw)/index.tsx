/**
 * On the Water — Home.
 *
 * The hunting Home is organised around dates: what opens, and when. This one
 * is organised around conditions: what the water is doing right now, then
 * what is open, then your species. Same bones -- micro label, greeting, one
 * headline, one card that outranks everything, then sections -- in the other
 * mode's voice.
 *
 * WHAT IS REAL AND WHAT IS NOT, which the screen says out loud:
 *
 *   Seasons & stocking   REAL, from the published fishing_rules already in
 *                        production -- Georgia's 29 waters and 33 rules were
 *                        transcribed from the agency pages by hand.
 *   The Today card       PLACEHOLDER. Flow, water temperature, the release
 *                        window and the almanac are invented until Phase 2
 *                        wires USGS and NWS.
 *   Licence banner       PLACEHOLDER. There is no licence-expiry model yet.
 *   Field plates         PLACEHOLDER. "Your species" implies a follow model
 *                        that fishing does not have.
 *
 * The marker in the header reflects which of those is true, because a screen
 * that looks finished while inventing limits is the thing that gets shown to
 * someone and believed.
 */
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Monogram } from '@/components/system';
import { ModeToggle } from '@/components/ModeToggle';
import { OtwLedgerRow } from '@/components/otw/OtwLedgerRow';
import { OtwLicenseBanner } from '@/components/otw/OtwLicenseBanner';
import { TodayOnTheWaterCard } from '@/components/otw/TodayOnTheWaterCard';
import { WavyRule } from '@/components/otw/WavyRule';
import { MODE_LABEL } from '@/content/brand';
import { useAuth } from '@/providers/AuthProvider';
import { useFishingRules } from '@/features/otw/queries';
import { useOtwStateCode } from '@/features/otw/useOtwStateCode';
import { ruleInForce, ruleSubtitle, speciesPhrase, windowPhrase } from '@/features/otw/format';
import { useOtwLicence } from '@/features/otw/useOtwLicence';
import { sublineFor } from '@/features/otw/conditions';
import { useGaugeConditions, useOtwAlmanac } from '@/features/otw/useGaugeConditions';
import { useGaugeSiteNo } from '@/lib/otwGauge';
import { conditionSentence, otwHeadlineSize, sentenceText } from '@/features/otw/sentences';
import { useMemo } from 'react';
import { otwLang, OTW_DISCLAIMER } from '@/theme/otwTokens';

const { color, space, type } = otwLang;

const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function partOfDayFor(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function OtwHome() {
  const router = useRouter();
  const { profile } = useAuth();

  const now = new Date();
  // Same field and same split as the hunting Home, so a name that renders in
  // one mode renders in the other.
  const firstName = (profile?.display_name ?? '').trim().split(' ')[0];
  const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // The same order the hunting Home uses: the state you said you live in,
  // else the one you are browsing. The header used to say "Georgia" whatever
  // you had picked, which was a lie for everyone else. One hook rather than
  // the four copies of that expression this mode used to carry -- see
  // useOtwStateCode for why that mattered.
  const { code: stateCode, name: stateName, row: stateRow } = useOtwStateCode();

  const { data: ruleData, isPending: rulesPending } = useFishingRules(stateCode);

  /**
   * The three rules worth leading with: a named water before statewide, and a
   * rule in force today before one that is not. A rule outside its window is
   * NOT a closed water -- see ruleInForce -- so it still earns a place, just a
   * lower one, and it shows its window instead of a status.
   */
  const realRows = useMemo(() => {
    if (!ruleData || !ruleData.speciesResolved) return null;
    const usable = ruleData.rules.filter((r) => r.speciesNames.length > 0);
    if (usable.length === 0) return null;
    const rank = (r: (typeof usable)[number]) =>
      (r.waterName ? 0 : 2) + (ruleInForce(r, todayISO) ? 0 : 1);
    return [...usable].sort((a, b) => rank(a) - rank(b)).slice(0, 3);
  }, [ruleData, todayISO]);

  // Live conditions: USGS for the flow, NWS at the gauge's own coordinates
  // for air and sky, suncalc on-device for the sun and the moon.
  // Null for everyone until somebody records an expiry, which is why the
  // banner is simply absent rather than showing a number nobody gave us.
  const licence = useOtwLicence(stateRow);

  // The gauge now follows the state in the chip above. Before this it was one
  // hardcoded default for the whole country, so a reader in Montana got
  // "Montana" in the header and "The Hooch is fishable." underneath it.
  //
  // A null siteNo is a real outcome -- no gauge in the catalogue for that
  // state -- and it is deliberately NOT backfilled with another state's
  // river. See the note rendered in its place below.
  const { siteNo } = useGaugeSiteNo(stateCode);
  const { conditions, seasonal, isPending } = useGaugeConditions(siteNo);
  const almanac = useOtwAlmanac(conditions?.gauge ?? null);

  // `seasonal` is what gives forty-nine states a verdict. Only Buford Dam
  // Tailwater has a wadeable threshold, so everywhere else the headline used
  // to report a bare number -- "The Yellowstone is running 2,410 cfs." --
  // which is true and nearly useless to somebody who does not already know
  // what 2,410 means on that river. conditionSentence prefers the threshold
  // where there is one, so Georgia's wording is untouched.
  const sentence = conditions
    ? conditionSentence(conditions.gauge.waterName, conditions.reading, seasonal)
    : null;
  const size = sentence ? otwHeadlineSize(sentenceText(sentence)) : 37;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Header — the mark, where you are, and the mode toggle. */}
        <View style={styles.topRow}>
          <View style={styles.topLeft}>
            <Monogram size={20} tint={color.river} dotTint={color.brass} />
            <View style={styles.locChip}>
              <View style={styles.locDot} />
              <Text style={styles.locText} numberOfLines={1}>
                {stateName || 'Pick a state'}
              </Text>
            </View>
          </View>
          <ModeToggle />
        </View>

        {/*
          NO EXAMPLE MARKER, because there is nothing left to mark.

          This banner named whatever on the screen was still invented, and it
          shrank as the screen got real: conditions came off in Phase 2 when
          the Today card started reading a verified USGS gauge, the licence
          came off when it started reading user_licenses, the seasons came
          off when a state with no rules began saying so, and the plates came
          off with the section above.

          Deleted rather than left computing an empty string: a marker that
          renders nothing is a marker nobody maintains, and the next
          placeholder to arrive deserves a deliberate decision rather than an
          inherited banner.
        */}

        <View style={styles.hero}>
          <Text style={styles.micro}>
            {WEEKDAYS[now.getDay()]}, {MONTHS[now.getMonth()]} {now.getDate()} ·{' '}
            {MODE_LABEL.otw.long.toUpperCase()}
          </Text>
          {firstName ? (
            <Text style={styles.greeting}>
              {partOfDayFor(now.getHours())}, <Text style={styles.greetingName}>{firstName}</Text>
            </Text>
          ) : (
            <Text style={styles.greeting}>{partOfDayFor(now.getHours())}</Text>
          )}

          {/* One headline per screen, with one accent word in italic river. */}
          {sentence ? (
            <Text
              style={[styles.headline, { fontSize: size, lineHeight: Math.round(size * 1.12) }]}
              accessibilityRole="header"
              accessibilityLabel={sentenceText(sentence)}
            >
              {sentence.lead}
              <Text style={styles.headlineAccent}>{sentence.emphasis}</Text>
              {sentence.tail}
            </Text>
          ) : null}
          {conditions ? <Text style={styles.subline}>{sublineFor(conditions)}</Text> : null}
          {/*
            No gauge for this state. The one thing this must not do is show a
            river somewhere else: the whole point of the state-aware default
            is that a flow from the wrong watershed is worse than no flow.
          */}
          {!siteNo ? (
            <Text style={styles.headlineQuiet} accessibilityRole="header">
              No river gauge{stateName ? ` in ${stateName}` : ''} yet.
            </Text>
          ) : null}
        </View>

        <OtwLicenseBanner daysLeft={licence.daysLeft} renewUrl={licence.renewUrl} />

        {conditions && almanac ? (
          <TodayOnTheWaterCard
            gaugeName={conditions.gauge.name}
            reading={conditions.reading}
            seasonal={seasonal}
            waterTempF={conditions.waterTempF}
            sky={almanac.sky}
            // TODO (Phase 2+): USACE generation schedules are out of scope, so
            // there is no release window to show. Hidden rather than static --
            // a frozen "Release 2:00 – 6:00 PM" beside a live flow reads as
            // today's schedule because everything around it is today's.
            releaseLabel={null}
            history={conditions.history}
            // The dashed tail is the scheduled release, which needs the same
            // schedules. Nothing is projected, so nothing is drawn.
            projection={[]}
            almanac={almanac}
            pending={isPending}
            onPickGauge={() => router.push('/otw-gauge')}
          />
        ) : !siteNo ? (
          <Pressable
            onPress={() => router.push('/otw-gauge')}
            accessibilityRole="button"
            accessibilityLabel="Choose a river gauge"
            style={({ pressed }) => [styles.noGauge, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.noGaugeBody}>
              Flow and water temperature come from U.S. Geological Survey gauges, and none is
              set{stateName ? ` for ${stateName}` : ''} yet. You can read any gauge in the country
              from here.
            </Text>
            <Text style={styles.noGaugeAction}>Choose a gauge →</Text>
          </Pressable>
        ) : null}

        <WavyRule tone="brass" style={styles.rule} />

        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>Seasons &amp; stocking</Text>
          <Text style={styles.sectionLink} onPress={() => router.push('/(otw)/waters')}>
            All waters ›
          </Text>
        </View>
        {realRows
          ? realRows.map((r, i) => {
              const inForce = ruleInForce(r, todayISO);
              const window = windowPhrase(r);
              return (
                <OtwLedgerRow
                  key={r.id}
                  kind={r.waterName ? 'rule' : 'season'}
                  /*
                   * SPECIES FIRST, water second.
                   *
                   * This read `waterName · species` on one truncated line, and
                   * "Clarks Hill Lake (J. Strom Thurmond)" is 36 characters, so
                   * the species never rendered: three Clarks Hill rules came out
                   * as three identical titles differing only in a creel number.
                   * The species is what the row is about -- it is the title on
                   * the Waters screen for the same reason -- and the water is
                   * context, so it moves down to the (now two-line) subtitle.
                   */
                  title={speciesPhrase(r.speciesNames)}
                  subtitle={
                    [r.waterName, ruleSubtitle(r) || r.extentNote]
                      .filter(Boolean)
                      .join(' · ') || 'See the regulations'
                  }
                  status={
                    inForce
                      ? { text: 'In force', tone: 'open' }
                      : { text: window ?? '—', tone: 'date' }
                  }
                  first={i === 0}
                />
              );
            })
          : /* Nothing invented here any more.
             *
             * This branch used to render PLACEHOLDER_LEDGER -- three made-up
             * seasons -- under an "EXAMPLE SEASONS" marker. Georgia and five
             * of its neighbours have real rules; the other forty-three
             * states have none, so every angler outside the Southeast met
             * invented regulations on the first screen of the fishing side.
             * A marker makes that honest, not harmless: it is still a
             * season-shaped sentence where the app has no season, and it is
             * the one thing this project cannot ship (see the span-row and
             * swallowed-failure classes).
             *
             * It also showed WHILE LOADING, because realRows returns null
             * for "no data yet" and "no data at all" alike -- the same
             * defect 8a58017 fixed in the waters list. Hence `pending`
             * first: a slow network must not look like an empty state. */
            <Text style={styles.ledgerNote}>
              {rulesPending
                ? 'Reading the ledger…'
                : stateName
                  ? `No fishing regulations published for ${stateName} yet. The hunting side is unaffected.`
                  : 'Pick a state to see its fishing regulations.'}
            </Text>}

        {/*
          "YOUR SPECIES" IS GONE, with its three plates.

          The heading promised a follow model: `user_waters` exists in the
          schema (20261209000000) and nothing can write a row to it, so the
          section showed the same three fish -- rainbow trout, striped bass,
          spotted bass -- to every angler in every state, and "Field plates
          ›" led to the Regs placeholder. Decoration that claims to be
          personal is worse than no section, because the reader cannot tell
          which parts of the screen are about them.

          It returns when there is something to follow and art to draw: three
          FishArtKey engravings exist against seventy-two species, which is
          the real blocker. FlyPlateCard is kept for that.
        */}
        <Text style={styles.disclaimer}>{OTW_DISCLAIMER}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.gutter, paddingTop: space.x12, paddingBottom: space.x38 },

  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topLeft: { flexDirection: 'row', alignItems: 'center', gap: space.x12, flexShrink: 1 },
  locChip: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  locDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.moss },
  locText: { fontFamily: type.ui, fontSize: 13, color: color.muted },

  notice: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: color.brass,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginTop: space.x12,
  },
  noticeText: {
    fontFamily: type.uiMedium,
    fontSize: 9.5,
    letterSpacing: 1.2,
    color: color.brassText,
  },

  hero: { marginTop: space.x16 },
  micro: {
    fontFamily: type.uiMedium,
    fontSize: type.size.micro,
    letterSpacing: type.microTracking,
    color: color.dim,
  },
  greeting: { fontFamily: type.ui, fontSize: 17, color: color.ink, marginTop: 5 },
  greetingName: { fontFamily: type.uiSemiBold, color: color.river },
  headline: { fontFamily: type.otwDisplay, color: color.ink, marginTop: space.x12 },
  headlineAccent: { fontFamily: type.otwDisplayItalic, color: color.river },
  subline: { fontFamily: type.ui, fontSize: 14.5, lineHeight: 21, color: color.muted, marginTop: 6 },

  /*
    The headline when there is no gauge to read. Same face and same slot as
    the real one, one step down in size and in `muted` rather than `ink`:
    it is a true sentence about the state of our data, so it belongs in the
    hero, but it is not news about a river and should not shout like it.
  */
  headlineQuiet: {
    fontFamily: type.otwDisplay,
    fontSize: 29,
    lineHeight: 33,
    color: color.muted,
    marginTop: space.x12,
  },
  noGauge: {
    marginTop: space.x16,
    padding: space.x16,
    borderRadius: 14,
    backgroundColor: color.tile,
    gap: space.x8,
  },
  noGaugeBody: { fontFamily: type.ui, fontSize: 14.5, lineHeight: 21, color: color.muted },
  noGaugeAction: { fontFamily: type.uiSemiBold, fontSize: 14.5, color: color.river },

  rule: { marginTop: space.section, marginBottom: space.x8 },

  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: space.x8,
    gap: space.x8,
  },
  sectionTitle: { fontFamily: type.otwDisplay, fontSize: 21, color: color.ink },
  sectionLink: { fontFamily: type.uiMedium, fontSize: 13, color: color.brassText },

  /* Sits where the ledger rows would be, so the section never collapses to
     a bare heading with nothing under it. */
  ledgerNote: {
    fontFamily: type.ui,
    fontSize: 13.5,
    lineHeight: 20,
    color: color.dim,
    marginTop: space.x12,
  },

  disclaimer: {
    fontFamily: type.ui,
    fontSize: 11.5,
    lineHeight: 17,
    color: color.dim,
    marginTop: space.section,
  },
});
