import React, { useEffect, useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  PoCStatus,
  runAllSqlcipherPoCStages,
  runStage2InitializationTests,
  runStage3WrongKeyTest,
  runStage4MigrationTest,
  runStage5WalAndSnapshotTest,
  runStage6CrossDeviceRestoreTest,
  StageResult,
} from './src/pocSqliteRunner';

const INITIAL_RESULTS: StageResult[] = [
  { stage: 'Stage 2', title: 'SQLCipher Init & Key Lifecycle', status: 'NOT TESTED', details: [] },
  { stage: 'Stage 3', title: 'Wrong-Key Negative & Non-Corruption', status: 'NOT TESTED', details: [] },
  { stage: 'Stage 4', title: 'Persisted Encryption Migration & Rollback', status: 'NOT TESTED', details: [] },
  { stage: 'Stage 5', title: 'WAL Mode, VACUUM INTO & backupDatabaseAsync', status: 'NOT TESTED', details: [] },
  { stage: 'Stage 6', title: 'Portable Backup & Device B Restore', status: 'NOT TESTED', details: [] },
];

export default function App() {
  const [results, setResults] = useState<StageResult[]>(INITIAL_RESULTS);
  const [running, setRunning] = useState(false);

  const updateSingleResult = (res: StageResult) => {
    setResults((prev) => prev.map((item) => (item.stage === res.stage ? res : item)));
  };

  const handleRunAll = async () => {
    setRunning(true);
    try {
      const all = await runAllSqlcipherPoCStages(updateSingleResult);
      setResults(all);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void handleRunAll();
  }, []);

  const handleRunStage = async (fn: () => Promise<StageResult>) => {
    setRunning(true);
    try {
      updateSingleResult(await fn());
    } finally {
      setRunning(false);
    }
  };

  const badgeColor = (status: PoCStatus) => {
    switch (status) {
      case 'PASS':
        return '#1b7a3d';
      case 'FAIL':
        return '#b42318';
      case 'BLOCKED':
        return '#b54708';
      default:
        return '#475467';
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>RUVILO SQLCipher PoC (Step 7.1)</Text>
      <View style={styles.buttonRow}>
        <Button title={running ? 'Running...' : 'Run All Stages (2-6)'} onPress={handleRunAll} disabled={running} />
      </View>
      <View style={styles.subButtons}>
        <Button title="S2 Init" onPress={() => handleRunStage(runStage2InitializationTests)} disabled={running} />
        <Button title="S3 Key" onPress={() => handleRunStage(runStage3WrongKeyTest)} disabled={running} />
        <Button title="S4 Mig" onPress={() => handleRunStage(runStage4MigrationTest)} disabled={running} />
        <Button title="S5 WAL" onPress={() => handleRunStage(runStage5WalAndSnapshotTest)} disabled={running} />
        <Button title="S6 Restore" onPress={() => handleRunStage(runStage6CrossDeviceRestoreTest)} disabled={running} />
      </View>
      <ScrollView style={styles.logBox}>
        {results.map((r) => (
          <View key={r.stage} style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>
                {r.stage}: {r.title}
              </Text>
              <Text style={[styles.badge, { color: badgeColor(r.status) }]}>{r.status}</Text>
            </View>
            {r.details.length === 0 ? (
              <Text style={styles.detailText}>Awaiting on-device execution.</Text>
            ) : (
              r.details.map((line, idx) => (
                <Text key={idx} style={styles.detailText}>
                  • {line}
                </Text>
              ))
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, paddingTop: 52, backgroundColor: '#ffffff' },
  title: { fontSize: 19, fontWeight: '700', marginBottom: 12 },
  buttonRow: { marginBottom: 8 },
  subButtons: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  logBox: { flex: 1 },
  card: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 8, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  cardTitle: { fontSize: 14, fontWeight: '600', flex: 1, paddingRight: 8 },
  badge: { fontSize: 13, fontWeight: '700' },
  detailText: { fontSize: 12, fontFamily: 'monospace', marginBottom: 3, color: '#334155' },
});
