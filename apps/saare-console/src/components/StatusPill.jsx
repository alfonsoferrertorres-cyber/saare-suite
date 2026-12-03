// saare-console/src/components/StatusPill.jsx
import React from 'react';
import { STATUS_TONES } from '../config/uiTheme';

export function StatusPill({
  children,
  tone = 'neutral',
  mono = false,
  size = 'sm',
  style = {},
}) {
  const palette = STATUS_TONES[tone] || STATUS_TONES.neutral;

  const sizeStyles =
    size === 'xs'
      ? { padding: '2px 7px', fontSize: 10.5 }
      : { padding: '3px 9px', fontSize: 11.5 };

  return (
    <span
      className={mono ? 'saare-mono' : undefined}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        borderRadius: 999,
        fontWeight: 600,
        lineHeight: 1.3,
        whiteSpace: 'nowrap',
        backgroundColor: palette.bg,
        color: palette.color,
        border: `1px solid ${palette.border}`,
        ...sizeStyles,
        ...style,
      }}
    >
      {children}
    </span>
  );
}

export default StatusPill;