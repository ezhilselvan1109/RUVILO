import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RootNavigator } from '@navigation/RootNavigator';
import { ErrorBoundary } from '@shared/components/ErrorBoundary';
import { ThemeProvider } from '@theme/theme';
import { DatabaseProvider } from './providers/DatabaseProvider';

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider initialMode="light">
        <ErrorBoundary>
          <DatabaseProvider>
            <RootNavigator />
          </DatabaseProvider>
        </ErrorBoundary>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
