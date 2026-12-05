import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  getAttendanceStatusMeta,
  type AttendanceStatusValue,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { CodeBadge } from './CodeBadge';
import { resolveToneColors, StatusPill } from './StatusPill';

export interface AttendanceRowProps {
  employeeName: string;
  employeeCode: string;
  roleTitle?: string | null;
  correctionCount?: number;
  status: AttendanceStatusValue | null;
  isPaid: boolean;
  overtimeMinutes: number;
  isLockedPeriod?: boolean;
  onSelectStatus: (status: AttendanceStatusValue) => void;
  onTogglePaidLeave: (paid: boolean) => void;
  onEditOvertime: () => void;
  testID?: string;
}

const STATUS_ORDER: readonly AttendanceStatusValue[] = [
  'PRESENT',
  'ABSENT',
  'HALF_DAY',
  'LEAVE',
  'HOLIDAY',
];

export function AttendanceRow({
  employeeName,
  employeeCode,
  roleTitle,
  correctionCount = 0,
  status,
  isPaid,
  overtimeMinutes,
  isLockedPeriod = false,
  onSelectStatus,
  onTogglePaidLeave,
  onEditOvertime,
  testID,
}: AttendanceRowProps) {
  const { tokens } = useAppTheme();
  const activeStatusMeta = status ? getAttendanceStatusMeta(status) : null;

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        tokens.elevation.card,
        {
          backgroundColor: tokens.colors.card,
          borderColor: tokens.colors.border,
          borderRadius: tokens.radius.card,
          padding: tokens.spacing.mdCompact,
          gap: tokens.spacing.sm,
        },
      ]}
    >
      <View style={styles.topRow}>
        <CodeBadge code={employeeCode} />

        <View style={{ flex: 1, gap: 2 }}>
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.textPrimary,
              fontSize: tokens.typography.body.fontSize,
              fontWeight: '700',
            }}
          >
            {employeeName}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.captionSm.fontSize,
              fontVariant: ['tabular-nums'],
            }}
          >
            {(roleTitle && roleTitle.trim().length > 0 ? roleTitle : 'Staff Member') +
              (correctionCount > 0 ? ` · Edited ${correctionCount}x` : '')}
          </Text>
        </View>

        <View style={styles.pillCol}>
          {activeStatusMeta ? (
            <StatusPill label={activeStatusMeta.label} tone={activeStatusMeta.tone} />
          ) : (
            <StatusPill label="Unmarked" tone="neutral" />
          )}
          {isLockedPeriod ? <StatusPill label="Finalized · Audit" tone="warning" /> : null}
        </View>
      </View>

      <View style={styles.pillBar}>
        {STATUS_ORDER.map((candidate) => {
          const meta = getAttendanceStatusMeta(candidate);
          const selected = status === candidate;
          const tone = resolveToneColors(tokens, meta.tone);

          return (
            <Pressable
              key={candidate}
              accessibilityRole="button"
              accessibilityLabel={`${employeeName} mark ${meta.label}`}
              accessibilityState={{ selected }}
              onPress={() => onSelectStatus(candidate)}
              style={({ pressed }) => [
                styles.statusBtn,
                {
                  minWidth: tokens.minTouchTargetDp,
                  minHeight: tokens.minTouchTargetDp,
                  borderRadius: tokens.radius.md,
                  borderColor: selected ? tone.border : tokens.colors.border,
                  backgroundColor: selected
                    ? tone.bg
                    : pressed
                      ? tokens.colors.surfacePressed
                      : tokens.colors.surfaceElevated,
                },
              ]}
            >
              <Text
                style={{
                  color: selected ? tone.text : tokens.colors.textSecondary,
                  fontSize: tokens.typography.labelMd.fontSize,
                  fontWeight: '700',
                }}
              >
                {meta.shortCode}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.footerRow}>
        {status === 'LEAVE' || status === 'HOLIDAY' ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={`${employeeName} paid leave toggle`}
            accessibilityState={{ checked: isPaid }}
            onPress={() => onTogglePaidLeave(!isPaid)}
            style={[
              styles.footerChip,
              {
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.md,
                borderColor: isPaid ? tokens.colors.success : tokens.colors.border,
                backgroundColor: isPaid ? tokens.colors.successBg : tokens.colors.surfaceElevated,
              },
            ]}
          >
            <Text
              style={{
                color: isPaid ? tokens.colors.success : tokens.colors.textSecondary,
                fontSize: tokens.typography.captionSm.fontSize,
                fontWeight: '600',
              }}
            >
              {isPaid ? 'Paid Leave: On' : 'Paid Leave: Unpaid'}
            </Text>
          </Pressable>
        ) : (
          <View />
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Edit overtime for ${employeeName}, current ${overtimeMinutes} minutes`}
          onPress={onEditOvertime}
          style={({ pressed }) => [
            styles.footerChip,
            {
              minHeight: tokens.minTouchTargetDp,
              borderRadius: tokens.radius.md,
              borderColor: overtimeMinutes > 0 ? tokens.colors.primary : tokens.colors.border,
              backgroundColor: pressed
                ? tokens.colors.surfacePressed
                : overtimeMinutes > 0
                  ? tokens.colors.primarySoft
                  : tokens.colors.surfaceElevated,
            },
          ]}
        >
          <Text
            style={{
              color: overtimeMinutes > 0 ? tokens.colors.primary : tokens.colors.textSecondary,
              fontSize: tokens.typography.captionSm.fontSize,
              fontWeight: '600',
              fontVariant: ['tabular-nums'],
            }}
          >
            OT: {overtimeMinutes}m
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pillCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  pillBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  statusBtn: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footerChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
