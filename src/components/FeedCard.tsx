// A single personalized insight card for the Home feed (WP-039).
//
// Rendering depends on the card's visualization type, never its category. Cards
// degrade gracefully: missing optional fields, unknown categories, and unknown
// chart types still render a valid headline/summary/metric.

import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Ionicons } from "@expo/vector-icons";
import { Card } from "./ui";
import { useTheme } from "../theme";
import { categoryMeta, feedCardShape, formatEvidenceValue } from "../feed/model";
import { FeedEvidence } from "../feed/contract";
import { FeedListItem } from "../data/feedStore";
import { CardVisualization, MetricBlock } from "./charts";

function sourceLabel(source: string): string {
  if (source === "workout_pal") return "WorkoutPal";
  if (source === "apple_health") return "Apple Health";
  return source;
}

function periodLabel(start: string | null, end: string | null): string | null {
  if (!start && !end) return null;
  if (start && end && start !== end) return `${start} – ${end}`;
  return start ?? end;
}

function evidenceEntries(evidence: FeedEvidence): { key: string; value: string }[] {
  return Object.entries(evidence)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => ({ key: key.replace(/_/g, " "), value: formatEvidenceValue(value) }))
    .filter((entry) => entry.value !== "");
}

export function FeedCard({
  card,
  onNotUseful,
  onUndo,
}: {
  card: FeedListItem;
  onNotUseful: (cardId: string) => void;
  onUndo: (cardId: string) => void;
}) {
  const t = useTheme();
  const meta = categoryMeta(card.category);
  const shape = feedCardShape(card);
  const [expanded, setExpanded] = useState(false);
  const entries = evidenceEntries(card.evidence);
  const period = periodLabel(card.periodStart, card.periodEnd);
  const sources = card.sources.map(sourceLabel).join(" · ");

  if (card.dismissed) {
    return (
      <Card style={styles.dismissedCard}>
        <View style={styles.dismissedRow}>
          <Ionicons name="eye-off-outline" size={18} color={t.secondary} />
          <Text style={[styles.dismissedText, { color: t.secondary }]}>Hidden from your feed</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Undo hide insight" hitSlop={8} onPress={() => onUndo(card.id)}>
            <Text style={[styles.undo, { color: t.text }]}>Undo</Text>
          </Pressable>
        </View>
      </Card>
    );
  }

  return (
    <Card style={styles.card}>
      <View style={styles.headerRow}>
        <View style={[styles.icon, { backgroundColor: t.elevated }]}>
          <Ionicons name={meta.icon as any} size={18} color={t.text} />
        </View>
        <Text style={[styles.category, { color: t.text }]}>{meta.label}</Text>
        <View style={{ flex: 1 }} />
        {!card.seen ? (
          <View style={[styles.newBadge, { backgroundColor: t.accent }]}>
            <Text style={[styles.newBadgeText, { color: t.onAccent }]}>NEW</Text>
          </View>
        ) : null}
      </View>

      <Text style={[styles.headline, { color: t.text }]}>{card.headline}</Text>

      <Text style={[styles.date, { color: t.secondary }]}>
        {new Date(card.publishedAt).toLocaleDateString()}
        {period ? ` · ${period}` : ""}
      </Text>

      {shape === "metric" && card.metric ? (
        <View style={styles.visualBlock}>
          <MetricBlock metric={card.metric} />
        </View>
      ) : card.visualization ? (
        <View style={styles.visualBlock}>
          <CardVisualization visualization={card.visualization} />
        </View>
      ) : null}

      <Text style={[styles.summary, { color: t.text }]}>{card.summary}</Text>

      {card.category === "correlations" ? (
        <Text style={[styles.correlationNote, { color: t.secondary }]}>Observed correlation — not proof of causation.</Text>
      ) : null}

      {entries.length > 0 ? (
        <View style={styles.evidenceWrap}>
          <Pressable accessibilityRole="button" accessibilityLabel={expanded ? "Hide evidence" : "Show evidence"} hitSlop={8} onPress={() => setExpanded((v) => !v)}>
            <Text style={[styles.evidenceToggle, { color: t.text }]}>{expanded ? "Hide evidence" : "Show evidence"}</Text>
          </Pressable>
          {expanded ? (
            <View style={styles.evidenceList}>
              {entries.map((entry) => (
                <Text key={entry.key} style={[styles.evidenceEntry, { color: t.secondary }]}>
                  {entry.key}: {entry.value}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.footerRow}>
        <Text style={[styles.sources, { color: t.secondary }]} numberOfLines={1}>
          {sources}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Mark insight as not useful" hitSlop={8} onPress={() => onNotUseful(card.id)} style={styles.notUseful}>
          <Text style={[styles.notUsefulText, { color: t.secondary }]}>Not useful</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 12, gap: 10 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  icon: { width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  category: { fontSize: 11, fontWeight: "900", letterSpacing: 1, textTransform: "uppercase" },
  newBadge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  newBadgeText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.5 },
  headline: { fontSize: 19, fontWeight: "800", lineHeight: 24 },
  date: { fontSize: 12 },
  visualBlock: { marginTop: 2 },
  summary: { fontSize: 15, lineHeight: 21 },
  correlationNote: { fontSize: 12, fontStyle: "italic" },
  evidenceWrap: { gap: 6 },
  evidenceToggle: { fontSize: 13, fontWeight: "700" },
  evidenceList: { gap: 2, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: "rgba(128,128,128,0.3)" },
  evidenceEntry: { fontSize: 13, lineHeight: 18 },
  footerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  sources: { fontSize: 12, flex: 1, marginRight: 12 },
  notUseful: { paddingVertical: 4 },
  notUsefulText: { fontSize: 12, textDecorationLine: "underline" },
  dismissedCard: { marginBottom: 12 },
  dismissedRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dismissedText: { flex: 1, fontSize: 14 },
  undo: { fontSize: 14, fontWeight: "800" },
});
