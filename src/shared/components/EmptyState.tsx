import { StyleSheet, Text, View } from 'react-native';
import { AppTheme } from '@theme/theme';

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: AppTheme.colors.surface,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.colors.border,
    padding: AppTheme.spacing.md,
  },
  title: { color: AppTheme.colors.textPrimary, fontSize: 15, fontWeight: '600', marginBottom: 4 },
  description: { color: AppTheme.colors.textMuted, fontSize: 13, lineHeight: 19 },
});
