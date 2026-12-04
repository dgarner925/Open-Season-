/**
 * Today on the Water — the one block on the OTW Home that outranks the rest.
 *
 * The woods' equivalent is the Daily Outlook card, and this keeps its
 * structure deliberately: a micro label, one big serif value, supporting
 * detail, then the four-column almanac. Somebody who knows one card can read
 * the other. What changes is the subject -- hunting leads with time, fishing
 * leads with flow.
 *
 * The status pill is driven by flowStatus(), which returns null on exactly
 * the readings that give the headline no verdict. A missing gauge shows no
 * pill rather than an encouraging one.
 *
 * Two different things can fill that pill, and only one can fire per gauge.
 * Where somebody set a wadeable threshold (Buford Dam Tailwater, and nowhere
 * else) it reads Wadeable / Near the top / High against that number. Where
 * nobody did, it reads Low / Normal / High / Very high against the gauge's
 * OWN published percentiles for today's date, and `seasonal` carries the
 * figure it was measured against so the claim is checkable on the card.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AlmanacColumns } from './AlmanacColumns';
import { Sparkline } from './Sparkline';
import { flowStatus, formatCfs, seasonalCaption, type FlowReading } from '@/features/otw/sentences';
import type { FlowPercentiles } from '@/features/otw/percentiles';
import type { OtwAlmanac } from '@/features/otw/conditions';
import { otwLang } from '@/theme/otwTokens';

const { color, radius, space, type } = otwLang;

export function TodayOnTheWaterCard({
  gaugeName,
  reading,
  seasonal = null,
  waterTempF,
  sky,
  releaseLabel,
  history,
  projection,
  almanac,
  pending = false,
  onPickGauge,
}: {
  gaugeName: string;
  reading: FlowReading;
  /**
   * What the gauge normally does on today's date, from the published record.
   *
   * Separate from `reading` deliberately: one is what the river did in the
   * last few hours and the other is what it has done for decades, and the
   * card has to be able to show the first without the second.
   */
  seasonal?: FlowPercentiles | null;
  waterTempF: number | null;
  sky: string | null;
  releaseLabel: string | null;
  history: number[];
  projection: number[];
  almanac: OtwAlmanac;
  /** The gauge has been asked but has not answered yet. Not the same as silent. */
  pending?: boolean;
  onPickGauge?: () => void;
}) {
  // The pill and the caption come from the same two functions the headline
  // uses, so the card cannot say "High" under a headline that says normal.
  const status = flowStatus(reading, seasonal);
  const caption = seasonalCaption(seasonal);
  const cfs = reading.cfs !== null && Number.isFinite(reading.cfs) && reading.cfs >= 0 ? reading.cfs : null;

  // Each absent part drops out rather than printing a placeholder dash that
  // reads as a measurement. "water —°F" looks like a reading of nothing.
  const detail = ['USGS gauge', waterTempF !== null ? `water ${waterTempF}°F` : null, sky || null]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.card}>
      {/* The inner keyline, inset so it reads as engraving rather than border. */}
      <View pointerEvents="none" style={styles.keyline} />

      <View style={styles.topRow}>
        <Text style={styles.micro}>TODAY ON THE WATER</Text>
        <Pressable
          onPress={onPickGauge}
          disabled={!onPickGauge}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Gauge: ${gaugeName}. Choose a different gauge.`}
          style={({ pressed }) => [styles.gaugeHit, pressed && !!onPickGauge && styles.gaugePressed]}
        >
          <Text style={styles.gauge} numberOfLines={1}>
            {gaugeName} ›
          </Text>
        </Pressable>
      </View>

      <View style={styles.valueRow}>
        <View style={styles.valueLeft}>
          {cfs !== null ? (
            <View style={styles.valueLine}>
              <Text style={styles.value}>{formatCfs(cfs)}</Text>
              <Text style={styles.unit}>cfs</Text>
            </View>
          ) : (
            // "Reading…" while the request is out, "No reading" once it has
            // come back empty. Showing the second during the first would
            // report a silent gauge that nobody has asked yet.
            <Text style={styles.noReading}>{pending ? 'Reading…' : 'No reading'}</Text>
          )}
          {detail ? <Text style={styles.detail}>{detail}</Text> : null}
        </View>

        <View style={styles.valueRight}>
          {status ? (
            <View style={styles.pill}>
              <View style={styles.pillDot} />
              <Text style={styles.pillText}>{status}</Text>
            </View>
          ) : null}
          {releaseLabel ? <Text style={styles.release}>{releaseLabel}</Text> : null}
          {/*
            The figure the pill was measured against. "High for the date" is
            a claim; a claim with its own yardstick printed beside it is one
            somebody can check -- and the years say how much of a record is
            behind it, because 95 years and 11 deserve different trust.
          */}
          {caption ? (
            <Text style={styles.seasonal} numberOfLines={2}>
              {caption}
            </Text>
          ) : null}
        </View>
      </View>

      <Sparkline
        history={history}
        projection={projection}
        lineColor={color.riverTextDim}
        nowColor={color.riverText}
        projectionColor={color.brassOnRiver}
        style={styles.spark}
      />

      <AlmanacColumns almanac={almanac} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.river,
    borderRadius: 18,
    padding: space.x16,
    marginTop: space.x16,
    shadowColor: '#1B2B36',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  keyline: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: 5,
    bottom: 5,
    borderWidth: 1,
    borderColor: color.keyline,
    borderRadius: 14,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.x8 },
  micro: {
    fontFamily: type.uiMedium,
    fontSize: type.size.micro,
    letterSpacing: type.microTracking,
    color: color.brassOnRiver,
  },
  gaugeHit: { flexShrink: 1 },
  gaugePressed: { opacity: 0.6 },
  gauge: {
    fontFamily: type.uiMedium,
    fontSize: type.size.micro,
    letterSpacing: 0.6,
    color: color.riverTextDim,
    flexShrink: 1,
  },

  valueRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: space.x8 },
  valueLeft: { flexShrink: 1 },
  valueLine: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  value: { fontFamily: type.display, fontSize: 40, lineHeight: 46, color: color.riverText },
  unit: { fontFamily: type.ui, fontSize: 15, color: color.riverTextDim },
  noReading: { fontFamily: type.display, fontSize: 28, lineHeight: 36, color: color.riverTextDim },
  detail: { fontFamily: type.ui, fontSize: 12.5, color: color.riverTextDim, marginTop: 1 },

  valueRight: { alignItems: 'flex-end', gap: space.x8, flexShrink: 0 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: color.mossText,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  pillDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: color.riverText },
  pillText: { fontFamily: type.uiSemiBold, fontSize: 11.5, color: color.riverText },
  release: { fontFamily: type.ui, fontSize: 12.5, color: color.riverTextDim },
  /*
    Right-aligned under the pill, two lines at most. Dim rather than full
    contrast: it is the evidence for the pill, not a reading of its own, and
    the one big number on this card stays the flow.
  */
  seasonal: {
    fontFamily: type.ui,
    fontSize: 11.5,
    lineHeight: 15,
    color: color.riverTextDim,
    textAlign: 'right',
    marginTop: 3,
  },

  spark: { marginTop: space.x12 },
});
