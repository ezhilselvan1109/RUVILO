import { StyleSheet, Text, View } from 'react-native';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useAppTheme } from '@theme/theme';
import { EmptyState } from './EmptyState';

export interface ChartSeriesItem {
  label: string;
  valuePaise: number;
  color?: string;
}

export interface ReportChartCardProps {
  title: string;
  subtitle?: string;
  currencyCode: string;
  series: ChartSeriesItem[];
  chartType: 'horizontalBar' | 'comparisonPair';
  emptyMessage: string;
  testID?: string;
}

export function ReportChartCard({
  title,
  subtitle,
  currencyCode,
  series,
  chartType,
  emptyMessage,
  testID,
}: ReportChartCardProps) {
  const { tokens } = useAppTheme();

  const maxAbs = series.reduce((acc, item) => Math.max(acc, Math.abs(item.valuePaise)), 0);

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.border,
          borderRadius: tokens.radius.lg,
          padding: tokens.spacing.md,
          gap: tokens.spacing.mdCompact,
        },
      ]}
    >
      <View style={{ gap: 2 }}>
        <Text
          style={{
            color: tokens.colors.textPrimary,
            fontSize: tokens.typography.headingMd.fontSize,
            fontWeight: tokens.typography.headingMd.fontWeight,
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              color: tokens.colors.textMuted,
              fontSize: tokens.typography.captionSm.fontSize,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      {series.length === 0 || maxAbs === 0 ? (
        <EmptyState title="No Chart Data" description={emptyMessage} />
      ) : chartType === 'comparisonPair' && series.length >= 2 ? (
        <View style={styles.pairRow}>
          {series.slice(0, 2).map((item, idx) => {
            const pct = Math.max(8, Math.round((Math.abs(item.valuePaise) / maxAbs) * 100));
            const barColor =
              item.color ?? (idx === 0 ? tokens.colors.success : tokens.colors.error);
            return (
              <View key={item.label} style={styles.pairItem}>
                <View style={styles.pairHeader}>
                  <Text
                    style={{
                      color: tokens.colors.textSecondary,
                      fontSize: tokens.typography.captionSm.fontSize,
                      fontWeight: '600',
                    }}
                  >
                    {item.label}
                  </Text>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.bodyMd.fontSize,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {formatMinorUnits(item.valuePaise, currencyCode)}
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: tokens.colors.surfaceElevated }]}>
                  <View style={[styles.fill, { width: `${pct}%`, backgroundColor: barColor }]} />
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {series.map((item, idx) => {
            const pct = Math.max(6, Math.round((Math.abs(item.valuePaise) / maxAbs) * 100));
            const barColor = item.color ?? (idx % 2 === 0 ? tokens.colors.primary : tokens.colors.info);
            return (
              <View key={item.label} style={{ gap: 4 }}>
                <View style={styles.pairHeader}>
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      color: tokens.colors.textSecondary,
                      fontSize: tokens.typography.captionSm.fontSize,
                    }}
                  >
                    {item.label}
                  </Text>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.captionSm.fontSize,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {formatMinorUnits(item.valuePaise, currencyCode)}
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: tokens.colors.surfaceElevated }]}>
                  <View style={[styles.fill, { width: `${pct}%`, backgroundColor: barColor }]} />
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
  pairRow: {
    gap: 12,
  },
  pairItem: {
    gap: 6,
  },
  pairHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  track: {
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
  },
});
