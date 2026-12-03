import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RootNavigator } from '@navigation/RootNavigator';
import { ErrorBoundary } from '@shared/components/ErrorBoundary';
import { DatabaseProvider } from './providers/DatabaseProvider';

export default function App() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <DatabaseProvider>
          <RootNavigator />
        </DatabaseProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
