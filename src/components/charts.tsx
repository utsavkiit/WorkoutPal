// View-based chart rendering for the personalized fitness feed (WP-039).
//
// Charts are rendered with plain React Native Views (no SVG, no new native
// module) so Release builds are unaffected and accessibility is fully under
// our control. Every chart renders value labels and text summaries rather than
// relying on color alone, and lays out horizontally so large Dynamic Type sizes
// reflow instead of clipping.

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { FeedMetric, FeedVisualization } from "../feed/contract";
import { Theme, useTheme } from "../theme";

export function formatValue(value: number, unit?: string): string {
  const formatted = Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
  return unit ? `${formatted} ${unit}` : formatted;
}

function valueSummary(points: { label: string; value: number }[], unit?: string): string {
  return points.map((p) => `${p.label} ${formatValue(p.value, unit)}`).join(", ");
}

function scale(values: number[]): number {
  return Math.max(...values.map((v) => Math.max(0, v)), 1);
}

function ChartShell({ title, summary, children }: { title?: string; summary: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={summary}>
      {title ? <Text style={[styles.chartTitle, { color: t.secondary }]}>{title}</Text> : null}
      {children}
    </View>
  );
}

function BarRow({ label, value, max, unit, color, t }: { label: string; value: number; max: number; unit?: string; color: string; t: Theme }) {
  const fraction = max > 0 ? Math.max(0, value) / max : 0;
  return (
    <View style={styles.barRow} accessible accessibilityLabel={`${label}: ${formatValue(value, unit)}`}>
      <Text style={[styles.barLabel, { color: t.secondary }]} numberOfLines={2}>{label}</Text>
      <View style={[styles.barTrack, { backgroundColor: t.elevated }]}>
        <View style={[styles.barFill, { width: `${Math.max(fraction * 100, value > 0 ? 2 : 0)}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.barValue, { color: t.text }]}>{formatValue(value, unit)}</Text>
    </View>
  );
}

function Legend({ items, colors, t }: { items: string[]; colors: string[]; t: Theme }) {
  return (
    <View style={styles.legendRow}>
      {items.map((label, i) => (
        <View key={label} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: colors[i % colors.length] }]} />
          <Text style={[styles.legendText, { color: t.secondary }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const PALETTE = ["#36C875", "#126A3A", "#7FB5E8", "#E8A87F", "#C9A0E8", "#E8C87F"];
function seriesColors(t: Theme): string[] {
  return [t.accent, t.accentDark, ...PALETTE.slice(2)];
}

function BarChartView({ visualization }: { visualization: Extract<FeedVisualization, { type: "bar_chart" }> }) {
  const t = useTheme();
  const colors = seriesColors(t);
  const points = visualization.series.flatMap((s) => s.points.map((p) => ({ ...p, series: s.label })));
  const max = scale(points.map((p) => p.value));
  return (
    <ChartShell title={visualization.title} summary={`${visualization.title ?? "Chart"}: ${points.map((p) => `${p.series}: ${p.label} ${formatValue(p.value, visualization.unit)}`).join(", ")}`}>
      {visualization.series.length > 1 ? <Legend items={visualization.series.map((s) => s.label)} colors={colors} t={t} /> : null}
      {points.map((p, i) => (
        <BarRow key={`${p.series}-${p.label}-${i}`} label={p.label} value={p.value} max={max} unit={visualization.unit} color={colors[visualization.series.findIndex((s) => s.label === p.series) % colors.length]} t={t} />
      ))}
    </ChartShell>
  );
}

function LineChartView({ visualization }: { visualization: Extract<FeedVisualization, { type: "line_chart" }> }) {
  const t = useTheme();
  const points = visualization.series.flatMap((s) => s.points.map((p) => ({ ...p, series: s.label })));
  const max = scale(points.map((p) => p.value));
  return (
    <ChartShell title={visualization.title} summary={`${visualization.title ?? "Trend"}: ${points.map((p) => `${p.label} ${formatValue(p.value, visualization.unit)}`).join(", ")}`}>
      {points.map((p, i) => (
        <View key={`${p.series}-${p.label}-${i}`} style={styles.lineRow} accessible accessibilityLabel={`${p.label}: ${formatValue(p.value, visualization.unit)}`}>
          <Text style={[styles.barLabel, { color: t.secondary }]} numberOfLines={2}>{p.label}</Text>
          <View style={styles.lineTrack}>
            <View style={[styles.lineBaseline, { backgroundColor: t.border }]} />
            <View style={[styles.lineDot, { left: `${Math.min(p.value / max, 1) * 100}%`, backgroundColor: t.accentDark }]} />
          </View>
          <Text style={[styles.barValue, { color: t.text }]}>{formatValue(p.value, visualization.unit)}</Text>
        </View>
      ))}
    </ChartShell>
  );
}

function ComparisonChartView({ visualization }: { visualization: Extract<FeedVisualization, { type: "comparison" }> }) {
  const t = useTheme();
  const max = scale(visualization.items.map((i) => i.value));
  return (
    <ChartShell title={visualization.title} summary={`${visualization.title ?? "Comparison"}: ${valueSummary(visualization.items, visualization.unit)}`}>
      {visualization.items.map((item) => (
        <BarRow key={item.label} label={item.label} value={item.value} max={max} unit={visualization.unit} color={t.accent} t={t} />
      ))}
    </ChartShell>
  );
}

function StackedBarChartView({ visualization }: { visualization: Extract<FeedVisualization, { type: "stacked_bar" }> }) {
  const t = useTheme();
  const colors = seriesColors(t);
  const maxTotal = Math.max(...visualization.bars.map((b) => b.segments.reduce((n, s) => n + Math.max(0, s.value), 0)), 1);
  const allLabels = Array.from(new Set(visualization.bars.flatMap((b) => b.segments.map((s) => s.label))));
  return (
    <ChartShell title={visualization.title} summary={`${visualization.title ?? "Distribution"}: ${visualization.bars.map((b) => `${b.label} (${valueSummary(b.segments, visualization.unit)})`).join(", ")}`}>
      {visualization.bars.map((bar) => {
        const total = bar.segments.reduce((n, s) => n + Math.max(0, s.value), 0);
        return (
          <View key={bar.label} style={styles.stackRow}>
            <Text style={[styles.barLabel, { color: t.secondary }]} numberOfLines={2}>{bar.label}</Text>
            <View style={[styles.stackTrack, { backgroundColor: t.elevated }]}>
              <View style={[styles.stackFill, { width: `${Math.min(total / maxTotal, 1) * 100}%` }]}>
                {bar.segments.map((segment, i) => (
                  <View
                    key={segment.label}
                    accessible
                    accessibilityLabel={`${segment.label}: ${formatValue(segment.value, visualization.unit)}`}
                    style={{ flex: Math.max(segment.value, 0.0001), backgroundColor: colors[i % colors.length] }}
                  />
                ))}
              </View>
            </View>
          </View>
        );
      })}
      <Legend items={allLabels} colors={colors} t={t} />
    </ChartShell>
  );
}

function ProgressChartView({ visualization }: { visualization: Extract<FeedVisualization, { type: "progress" }> }) {
  const t = useTheme();
  const fraction = visualization.target > 0 ? Math.min(Math.max(0, visualization.value / visualization.target), 1) : 0;
  const percent = Math.round(fraction * 100);
  return (
    <ChartShell title={visualization.title} summary={`${visualization.title ?? "Progress"}: ${formatValue(visualization.value, visualization.unit)} of ${formatValue(visualization.target, visualization.unit)} (${percent}%)`}>
      <View style={[styles.progressTrack, { backgroundColor: t.elevated }]}>
        <View style={[styles.progressFill, { width: `${percent}%`, backgroundColor: t.accent }]} />
      </View>
      <Text style={[styles.progressText, { color: t.text }]}>{formatValue(visualization.value, visualization.unit)} of {formatValue(visualization.target, visualization.unit)} · {percent}%</Text>
    </ChartShell>
  );
}

export function MetricBlock({ metric }: { metric: FeedMetric }) {
  const t = useTheme();
  const trendIcon = metric.trend === "up" ? "▲" : metric.trend === "down" ? "▼" : metric.trend === "flat" ? "—" : "";
  const trendColor = metric.trend === "up" ? t.accentDark : metric.trend === "down" ? t.danger : t.secondary;
  return (
    <View accessible accessibilityLabel={`${metric.label}: ${metric.prefix ?? ""}${formatValue(metric.value, metric.unit)}${metric.trend ? `, trending ${metric.trend}` : ""}`}>
      <Text style={[styles.metricLabel, { color: t.secondary }]}>{metric.label}</Text>
      <View style={styles.metricRow}>
        <Text style={[styles.metricValue, { color: t.text }]}>
          {metric.prefix ?? ""}
          {formatValue(metric.value, metric.unit)}
        </Text>
        {metric.trend ? <Text style={[styles.metricTrend, { color: trendColor }]}>{trendIcon}</Text> : null}
      </View>
    </View>
  );
}

export function CardVisualization({ visualization }: { visualization: FeedVisualization }) {
  switch (visualization.type) {
    case "bar_chart":
      return <BarChartView visualization={visualization} />;
    case "line_chart":
      return <LineChartView visualization={visualization} />;
    case "comparison":
      return <ComparisonChartView visualization={visualization} />;
    case "stacked_bar":
      return <StackedBarChartView visualization={visualization} />;
    case "progress":
      return <ProgressChartView visualization={visualization} />;
    default:
      // Unknown visualization types degrade gracefully to nothing; the card
      // still renders its headline, summary, and metric.
      return null;
  }
}

const styles = StyleSheet.create({
  chartTitle: { fontSize: 13, fontWeight: "700", marginBottom: 8 },
  legendRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  legendText: { fontSize: 12 },
  barRow: { flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 3, minHeight: 28 },
  barLabel: { width: 96, fontSize: 13, flexShrink: 0 },
  barTrack: { flex: 1, height: 16, borderRadius: 4, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 4 },
  barValue: { width: 64, fontSize: 13, fontWeight: "700", textAlign: "right", flexShrink: 0 },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 5, minHeight: 24 },
  lineTrack: { flex: 1, height: 22, justifyContent: "center" },
  lineBaseline: { height: 2 },
  lineDot: { position: "absolute", width: 10, height: 10, borderRadius: 5, marginLeft: -5 },
  stackRow: { flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 3, minHeight: 24 },
  stackTrack: { flex: 1, height: 16, borderRadius: 4, overflow: "hidden" },
  stackFill: { height: "100%", flexDirection: "row", borderRadius: 4, overflow: "hidden" },
  progressTrack: { height: 16, borderRadius: 8, overflow: "hidden", marginBottom: 6 },
  progressFill: { height: "100%", borderRadius: 8 },
  progressText: { fontSize: 13, fontWeight: "700" },
  metricLabel: { fontSize: 12, fontWeight: "700" },
  metricRow: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 2 },
  metricValue: { fontSize: 34, fontWeight: "900", letterSpacing: -1 },
  metricTrend: { fontSize: 18, fontWeight: "800", marginBottom: 4 },
});
