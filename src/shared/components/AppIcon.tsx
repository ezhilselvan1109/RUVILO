import type { ReactNode } from 'react';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';
import { useAppTheme } from '@theme/theme';

export type AppIconName =
  | 'home'
  | 'wallet'
  | 'users'
  | 'chart'
  | 'more'
  | 'settings'
  | 'calendar'
  | 'payroll'
  | 'arrowLeft'
  | 'chevronRight'
  | 'chevronLeft'
  | 'chevronDown'
  | 'plus'
  | 'close'
  | 'check'
  | 'search'
  | 'filter'
  | 'edit'
  | 'trash'
  | 'lock'
  | 'fingerprint'
  | 'shield'
  | 'eye'
  | 'eyeOff'
  | 'cloudUpload'
  | 'download'
  | 'share'
  | 'info'
  | 'warning'
  | 'building'
  | 'user'
  | 'paperclip'
  | 'sliders'
  | 'refresh';

export interface AppIconProps {
  name: AppIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  accessibilityLabel?: string;
  testID?: string;
}

interface StrokeProps {
  stroke: string;
  strokeWidth: number;
}

function renderIconShape(name: AppIconName, { stroke, strokeWidth }: StrokeProps): ReactNode {
  const common = {
    stroke,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none' as const,
  };

  switch (name) {
    case 'home':
      return (
        <>
          <Path d="M3 10.5L12 3l9 7.5" {...common} />
          <Path d="M5.5 9.5V20h13V9.5" {...common} />
          <Path d="M9.5 20v-5.5h5V20" {...common} />
        </>
      );
    case 'wallet':
      return (
        <>
          <Rect x="3" y="6" width="18" height="13" rx="2.5" {...common} />
          <Path d="M3 9.5h18" {...common} />
          <Circle cx="16.5" cy="14" r="1" fill={stroke} />
        </>
      );
    case 'users':
      return (
        <>
          <Circle cx="9" cy="8.5" r="3" {...common} />
          <Path d="M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5" {...common} />
          <Path d="M16 6.2a2.6 2.6 0 0 1 0 5" {...common} />
          <Path d="M17.5 14.8c2 .5 3.3 2 3.3 4.7" {...common} />
        </>
      );
    case 'chart':
      return (
        <>
          <Path d="M4 19.5h16" {...common} />
          <Rect x="6" y="12" width="3" height="7.5" rx="0.8" {...common} />
          <Rect x="10.8" y="8" width="3" height="11.5" rx="0.8" {...common} />
          <Rect x="15.5" y="5" width="3" height="14.5" rx="0.8" {...common} />
        </>
      );
    case 'more':
      return (
        <>
          <Line x1="4.5" y1="7" x2="19.5" y2="7" {...common} />
          <Line x1="4.5" y1="12" x2="19.5" y2="12" {...common} />
          <Line x1="4.5" y1="17" x2="19.5" y2="17" {...common} />
        </>
      );
    case 'settings':
      return (
        <>
          <Circle cx="12" cy="12" r="3.2" {...common} />
          <Path
            d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"
            {...common}
          />
        </>
      );
    case 'calendar':
      return (
        <>
          <Rect x="3.5" y="5" width="17" height="15.5" rx="2.5" {...common} />
          <Line x1="3.5" y1="9.5" x2="20.5" y2="9.5" {...common} />
          <Line x1="8" y1="3" x2="8" y2="6.5" {...common} />
          <Line x1="16" y1="3" x2="16" y2="6.5" {...common} />
        </>
      );
    case 'payroll':
      return (
        <>
          <Rect x="4" y="3.5" width="16" height="17" rx="2" {...common} />
          <Line x1="8" y1="8.5" x2="16" y2="8.5" {...common} />
          <Line x1="8" y1="12.5" x2="16" y2="12.5" {...common} />
          <Line x1="8" y1="16.5" x2="12.5" y2="16.5" {...common} />
        </>
      );
    case 'arrowLeft':
      return (
        <>
          <Line x1="19" y1="12" x2="5" y2="12" {...common} />
          <Polyline points="11 6 5 12 11 18" {...common} />
        </>
      );
    case 'chevronRight':
      return <Polyline points="9 6 15 12 9 18" {...common} />;
    case 'chevronLeft':
      return <Polyline points="15 6 9 12 15 18" {...common} />;
    case 'chevronDown':
      return <Polyline points="6 9 12 15 18 9" {...common} />;
    case 'plus':
      return (
        <>
          <Line x1="12" y1="5" x2="12" y2="19" {...common} />
          <Line x1="5" y1="12" x2="19" y2="12" {...common} />
        </>
      );
    case 'close':
      return (
        <>
          <Line x1="6" y1="6" x2="18" y2="18" {...common} />
          <Line x1="18" y1="6" x2="6" y2="18" {...common} />
        </>
      );
    case 'check':
      return <Polyline points="5 12.5 9.5 17 19 7.5" {...common} />;
    case 'search':
      return (
        <>
          <Circle cx="11" cy="11" r="6.5" {...common} />
          <Line x1="16" y1="16" x2="20.5" y2="20.5" {...common} />
        </>
      );
    case 'filter':
      return <Path d="M4 5.5h16l-6 7v5l-4 2v-7l-6-7z" {...common} />;
    case 'edit':
      return (
        <>
          <Path d="M12 20h9" {...common} />
          <Path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" {...common} />
        </>
      );
    case 'trash':
      return (
        <>
          <Path d="M4 7h16" {...common} />
          <Path d="M9 7V4.5h6V7" {...common} />
          <Path d="M6.5 7l1 12.5h9l1-12.5" {...common} />
        </>
      );
    case 'lock':
      return (
        <>
          <Rect x="5" y="10.5" width="14" height="10" rx="2" {...common} />
          <Path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" {...common} />
        </>
      );
    case 'fingerprint':
      return (
        <>
          <Path d="M12 11.5v4" {...common} />
          <Path d="M8.5 16v-3.5a3.5 3.5 0 0 1 7 0V16" {...common} />
          <Path d="M5.5 15.5v-3a6.5 6.5 0 0 1 13 0v3" {...common} />
          <Path d="M7.5 6.5a8.5 8.5 0 0 1 9 0" {...common} />
        </>
      );
    case 'shield':
      return (
        <>
          <Path d="M12 3l7 3v5.5c0 4.5-3 8-7 9.5-4-1.5-7-5-7-9.5V6l7-3z" {...common} />
          <Polyline points="9 12 11 14 15.5 9.5" {...common} />
        </>
      );
    case 'eye':
      return (
        <>
          <Path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" {...common} />
          <Circle cx="12" cy="12" r="2.5" {...common} />
        </>
      );
    case 'eyeOff':
      return (
        <>
          <Path d="M3 3l18 18" {...common} />
          <Path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3.1 3.7" {...common} />
          <Path d="M6.4 8.2A16.5 16.5 0 0 0 2.5 12s3.5 6 9.5 6c1.5 0 2.8-.3 4-.9" {...common} />
        </>
      );
    case 'cloudUpload':
      return (
        <>
          <Path d="M7 18.5h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7 9a4 4 0 0 0 0 9.5z" {...common} />
          <Polyline points="12 11 12 17" {...common} />
          <Polyline points="9.5 13.5 12 11 14.5 13.5" {...common} />
        </>
      );
    case 'download':
      return (
        <>
          <Path d="M12 4v11" {...common} />
          <Polyline points="8 11.5 12 15.5 16 11.5" {...common} />
          <Path d="M4.5 19.5h15" {...common} />
        </>
      );
    case 'share':
      return (
        <>
          <Circle cx="18" cy="5.5" r="2.3" {...common} />
          <Circle cx="6" cy="12" r="2.3" {...common} />
          <Circle cx="18" cy="18.5" r="2.3" {...common} />
          <Line x1="8.1" y1="10.9" x2="15.9" y2="6.6" {...common} />
          <Line x1="8.1" y1="13.1" x2="15.9" y2="17.4" {...common} />
        </>
      );
    case 'info':
      return (
        <>
          <Circle cx="12" cy="12" r="9" {...common} />
          <Line x1="12" y1="11" x2="12" y2="16" {...common} />
          <Circle cx="12" cy="8" r="0.8" fill={stroke} />
        </>
      );
    case 'warning':
      return (
        <>
          <Path d="M12 3.5L21 19.5H3L12 3.5z" {...common} />
          <Line x1="12" y1="9.5" x2="12" y2="14" {...common} />
          <Circle cx="12" cy="16.8" r="0.8" fill={stroke} />
        </>
      );
    case 'building':
      return (
        <>
          <Rect x="4.5" y="4" width="15" height="16.5" rx="1.5" {...common} />
          <Line x1="8.5" y1="8.5" x2="10.5" y2="8.5" {...common} />
          <Line x1="13.5" y1="8.5" x2="15.5" y2="8.5" {...common} />
          <Line x1="8.5" y1="12.5" x2="10.5" y2="12.5" {...common} />
          <Line x1="13.5" y1="12.5" x2="15.5" y2="12.5" {...common} />
          <Path d="M10 20.5v-4h4v4" {...common} />
        </>
      );
    case 'user':
      return (
        <>
          <Circle cx="12" cy="8" r="3.5" {...common} />
          <Path d="M5 19.5c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5" {...common} />
        </>
      );
    case 'paperclip':
      return (
        <Path
          d="M21 11.3l-8.4 8.4a5 5 0 0 1-7.1-7.1l8.4-8.4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.6 1.6 0 0 1-2.3-2.3l7.6-7.6"
          {...common}
        />
      );
    case 'sliders':
      return (
        <>
          <Line x1="4" y1="7" x2="20" y2="7" {...common} />
          <Line x1="4" y1="12" x2="20" y2="12" {...common} />
          <Line x1="4" y1="17" x2="20" y2="17" {...common} />
          <Circle cx="9" cy="7" r="2" fill={stroke} />
          <Circle cx="15" cy="12" r="2" fill={stroke} />
          <Circle cx="10" cy="17" r="2" fill={stroke} />
        </>
      );
    case 'refresh':
      return (
        <>
          <Path d="M19.5 11.5a7.5 7.5 0 1 1-2.1-5.2" {...common} />
          <Polyline points="19.5 4 19.5 8 15.5 8" {...common} />
        </>
      );
  }
}

/**
 * Shared SVG line icon component backed by `react-native-svg` and
 * `useAppTheme()` tokens (`RED-002` Scope G).
 */
export function AppIcon({
  name,
  size = 20,
  color,
  strokeWidth = 1.85,
  accessibilityLabel,
  testID,
}: AppIconProps) {
  const { tokens } = useAppTheme();
  const resolvedColor = color ?? tokens.colors.textPrimary;

  return (
    <Svg
      testID={testID}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? 'yes' : 'no-hide-descendants'}
    >
      {renderIconShape(name, { stroke: resolvedColor, strokeWidth })}
    </Svg>
  );
}
