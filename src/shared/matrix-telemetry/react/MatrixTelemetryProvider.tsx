'use client';

import React, { useEffect } from 'react';
import type { DiagnosticLang } from '../diagnostics';
import { initMatrixTelemetry } from '../engine';
import type { MatrixTelemetryConfig } from '../types';
import { MatrixTelemetryDrawer } from './MatrixTelemetryDrawer';

export interface MatrixTelemetryProviderProps extends MatrixTelemetryConfig {
  lang?: DiagnosticLang;
}

export const MatrixTelemetryProvider: React.FC<MatrixTelemetryProviderProps> = ({
  site,
  bu,
  cabinMode,
  cabinId,
  endpoint,
  flushIntervalMs,
  batchSize,
  enableNetwork,
  respectDnt,
  lang = 'zh',
}) => {
  useEffect(() => {
    const engine = initMatrixTelemetry({
      site,
      bu,
      cabinMode,
      cabinId,
      endpoint:
        endpoint ||
        (globalThis as unknown as { process?: { env?: Record<string, string> } }).process?.env
          ?.NEXT_PUBLIC_MATRIX_TELEMETRY_ENDPOINT ||
        'https://telemetry.shinemight.com',
      flushIntervalMs,
      batchSize,
      enableNetwork,
      respectDnt,
    });
    return () => {
      engine.stop();
    };
  }, [site, bu, cabinMode, cabinId, endpoint, flushIntervalMs, batchSize, enableNetwork, respectDnt]);

  return <MatrixTelemetryDrawer lang={lang} />;
};
