'use client';

import React from 'react';
import { NativeShell } from '@matrix/native-ui';

export function MatrixNativeShell({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <NativeShell useThemeVars maxWidth="full">
      {children}
    </NativeShell>
  );
}
