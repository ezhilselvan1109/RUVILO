import React, { useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  runAllNativeCryptoBenchmarks,
  runSectionCoexistence,
  runTestAPbkdf2,
  runTestBAesGcm,
  runTestCSecureRng,
  runTestDCrossVectors,
  type BenchSectionResult,
} from './src/benchmarkRunner';

const INITIAL_SECTIONS: BenchSectionResult[] = [
  { id: 'coexistence', title: 'Preflight: SQLCipher + Crypto Coexistence', status: 'NOT TESTED', details: ['Awaiting run.'] },
  { id: 'testC', title: 'Test C: Secure Random Generation (256-bit Key / 128-bit Salt)', status: 'NOT TESTED', details: ['Awaiting run.'] },
  { id: 'testD', title: 'Test D: Bit-for-Bit Cross-Implementation Vectors', status: 'NOT TESTED', details: ['Awaiting run.'] },
  { id: 'testA', title: 'Test A: PBKDF2-HMAC-SHA256 (600,000 iters x 5)', status: 'NOT TESTED', details: ['Awaiting run.'] },
  { id: 'testB', title: 'Test B: AES-256-GCM (1MB / 10MB / 50MB + Tamper)', status: 'NOT TESTED', details: ['Awaiting run.'] },
];

export default function App() {
  const [sections, setSections] = useState<BenchSectionResult[]>(INITIAL_SECTIONS);
  const [running, setRunning] = useState(false);

  const updateSection = (updated: BenchSectionResult) => {
    setSections((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const executeAll = async () => {
    if (running) return;
    setRunning(true);
    setSections(INITIAL_SECTIONS);
    try {
      await runAllNativeCryptoBenchmarks(updateSection);
    } finally {
      setRunning(false);
    }
  };

  const executeSingle = async (fn: (u: (r: BenchSectionResult) => void) => Promise<BenchSectionResult>) => {
    if (running) return;
    setRunning(true);
    try {
      await fn(updateSection);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    executeAll();
  }, []);

  const badgeColor = (status: BenchSectionResult['status']) => {
    switch (status) {
      case 'PASS':
        return '#15803d';
      case 'FAIL':
        return '#b91c1c';
      case 'PARTIAL':
        return '#b45309';
      case 'RUNNING':
        return '#1d4ed8';
      default:
        return '#475569';
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.header}>RUVILO Native Crypto Benchmark (Step 7.3)</Text>
      <TouchableOpacity style={[styles.primaryBtn, running && styles.disabled]} onPress={executeAll} disabled={running}>
        <Text style={styles.btnText}>{running ? 'RUNNING...' : 'RUN ALL BENCHMARKS'}</Text>
      </TouchableOpacity>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.smallBtn, running && styles.disabled]} onPress={() => executeSingle(runSectionCoexistence)} disabled={running}>
          <Text style={styles.btnText}>COEX</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.smallBtn, running && styles.disabled]} onPress={() => executeSingle(runTestCSecureRng)} disabled={running}>
          <Text style={styles.btnText}>RNG</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.smallBtn, running && styles.disabled]} onPress={() => executeSingle(runTestDCrossVectors)} disabled={running}>
          <Text style={styles.btnText}>VECT</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.smallBtn, running && styles.disabled]} onPress={() => executeSingle(runTestAPbkdf2)} disabled={running}>
          <Text style={styles.btnText}>PBKDF2</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.smallBtn, running && styles.disabled]} onPress={() => executeSingle(runTestBAesGcm)} disabled={running}>
          <Text style={styles.btnText}>AES</Text>
        </TouchableOpacity>
      </View>
      <ScrollView style={styles.scroll}>
        {sections.map((sec) => (
          <View key={sec.id} style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>{sec.title}</Text>
              <Text style={[styles.badge, { color: badgeColor(sec.status) }]}>{sec.status}</Text>
            </View>
            {sec.details.map((line, idx) => (
              <Text key={idx} style={styles.detail}>
                • {line}
              </Text>
            ))}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a', padding: 14 },
  header: { color: '#f8fafc', fontSize: 18, fontWeight: '700', marginBottom: 10 },
  primaryBtn: { backgroundColor: '#2563eb', padding: 10, borderRadius: 8, alignItems: 'center', marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, gap: 6 },
  smallBtn: { flex: 1, backgroundColor: '#334155', padding: 8, borderRadius: 6, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  btnText: { color: '#ffffff', fontWeight: '600', fontSize: 12 },
  scroll: { flex: 1 },
  card: { backgroundColor: '#1e293b', borderRadius: 8, padding: 12, marginBottom: 10 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8 },
  cardTitle: { color: '#e2e8f0', fontSize: 14, fontWeight: '700', flex: 1 },
  badge: { fontSize: 12, fontWeight: '800' },
  detail: { color: '#cbd5e1', fontSize: 12, lineHeight: 17, marginTop: 2 },
});
