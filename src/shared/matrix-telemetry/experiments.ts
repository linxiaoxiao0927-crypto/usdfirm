/**
 * Zero-latency deterministic FNV-1a 32-bit hash bucketing for lightweight A/B experiments.
 * Ensures first-frame assignment without layout flicker or network round-trips.
 */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function assignExperimentVariant<T extends string>(
  subjectId: string,
  experimentKey: string,
  variants: readonly T[],
): T {
  if (variants.length === 0) {
    throw new Error('[MatrixTelemetry] Experiment variants must not be empty');
  }
  if (variants.length === 1) return variants[0];
  const bucket = fnv1a32(`${subjectId}:${experimentKey}`) % variants.length;
  return variants[bucket];
}
