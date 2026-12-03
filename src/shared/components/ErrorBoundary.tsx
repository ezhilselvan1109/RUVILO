import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { redactText } from '@core/logging/Logger';
import { AppTheme } from '@theme/theme';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error);
    return { hasError: true, errorMessage: redactText(raw) };
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.container}>
          <Text style={styles.title}>Unexpected Application Error</Text>
          <Text style={styles.body}>{this.state.errorMessage}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.button}
            onPress={() => this.setState({ hasError: false, errorMessage: '' })}
          >
            <Text style={styles.buttonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.colors.background,
    padding: AppTheme.spacing.lg,
    justifyContent: 'center',
  },
  title: { color: AppTheme.colors.error, fontSize: 18, fontWeight: '700', marginBottom: 8 },
  body: { color: AppTheme.colors.textSecondary, fontSize: 14, marginBottom: 20 },
  button: {
    minHeight: AppTheme.minTouchTargetDp,
    backgroundColor: AppTheme.colors.primary,
    borderRadius: AppTheme.radius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: { color: AppTheme.colors.primaryText, fontWeight: '600' },
});
