import { StyleSheet, Text, View } from 'react-native';
import { useSessionStore } from '@core/session/SessionStore';
import { AppTheme } from '@theme/theme';

export function ContextHeader() {
  const ownerName = useSessionStore((s) => s.activeOwnerName);
  const businessName = useSessionStore((s) => s.activeBusinessName);
  const currency = useSessionStore((s) => s.activeCurrencyCode);

  return (
    <View style={styles.bar}>
      <Text style={styles.title}>RUVILO</Text>
      <Text style={styles.subtitle}>
        {ownerName ? `${ownerName} · ${businessName ?? 'Select Business'} (${currency})` : 'No Active Owner'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: AppTheme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: AppTheme.colors.border,
    paddingHorizontal: AppTheme.spacing.md,
    paddingVertical: AppTheme.spacing.sm,
  },
  title: { color: AppTheme.colors.textPrimary, fontSize: 16, fontWeight: '700' },
  subtitle: { color: AppTheme.colors.textSecondary, fontSize: 12, marginTop: 2 },
});
