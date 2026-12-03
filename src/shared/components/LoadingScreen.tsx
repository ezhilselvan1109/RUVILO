import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AppTheme } from '@theme/theme';

export function LoadingScreen({ message = 'Initializing encrypted local workspace...' }: { message?: string }) {
  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={AppTheme.colors.primary} />
      <Text style={styles.label}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: AppTheme.spacing.lg,
  },
  label: {
    marginTop: AppTheme.spacing.md,
    color: AppTheme.colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },
});
