import type { CabinMode, FinMatrixCabinId, TelemetryPropValue } from './types';

export const FINMATRIX_ISOLATED_SITES: ReadonlySet<string> = new Set([
  'itisdeal',
  'usdfirm',
  'xpayes',
  'itiscoin',
  'asdcoin',
]);

const PII_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b1[3-9]\d{9}\b/g, '<phone>'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>'],
  [/(bearer\s+|token[=:]\s*|sk-[a-z0-9_-]+|eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)/gi, '<secret>'],
  [/\b(?:\d[ -]*?){13,19}\b/g, '<card>'],
];

export function scrubPiiText(input: string, maxLen = 240): string {
  let out = input;
  for (const [pattern, replacement] of PII_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out.slice(0, maxLen);
}

/**
 * Scrub PII, query tokens, OAuth codes, cookies, and API secrets from crash
 * stacks and breadcrumbs WITHOUT truncating stacks down to 240 chars.
 */
export function scrubCrashText(input: string, maxLen = 16384): string {
  if (!input) return '';
  let out = String(input);
  // Strip sensitive query parameters (?t=, sig=, sm_report_key=, code=, token=, etc.) preserving :line:col)
  out = out.replace(
    /([?&](?:t|token|access_token|refresh_token|id_token|sig|signature|sm_report_key|code|auth|key|api_key|apikey|secret|password|passwd|pwd|session|session_id|jwt|ticket)=)[^&#\s"'<>):]+/gi,
    '$1<redacted>',
  );
  // Strip sensitive headers
  out = out.replace(
    /\b(authorization\s*[:=]\s*(?:bearer\s+)?|cookie\s*[:=]\s*|set-cookie\s*[:=]\s*|x-api-key\s*[:=]\s*)[^\r\n;,]+/gi,
    '$1<redacted>',
  );
  // Strip Bearer, JWT, API keys, and inline secret params
  out = out.replace(/\bbearer\s+[a-z0-9._~+/=-]{8,}/gi, 'Bearer <secret>');
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g, '<jwt>');
  out = out.replace(/\b(?:sk|pk|rk|ghp|gho|glpat|xoxb|xoxp|cfp|AIza)[-_A-Za-z0-9]{12,}/g, '<secret>');
  out = out.replace(
    /\b(sm_report_key|api_key|access_token|refresh_token|secret|password|passwd)\s*[=:]\s*['"]?[^\s'",;&}):]+['"]?/gi,
    '$1=<secret>',
  );
  // Strip emails & CN phone numbers
  out = out.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>');
  out = out.replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '<phone>');
  // Strip standard payment card numbers while preserving hex pointers & timestamps
  out = out.replace(
    /(?<![0-9a-fxA-FX])(?:4\d{3}|5[1-5]\d{2}|6[02]\d{2}|3[47]\d{2})[ -]?\d{4}[ -]?\d{4}[ -]?\d{1,7}(?![0-9a-fA-F])/g,
    '<card>',
  );
  return out.length > maxLen ? out.slice(0, maxLen) : out;
}

export function sanitizeProps(
  props: Record<string, unknown>,
  isIsolatedCabin = false,
): Record<string, TelemetryPropValue> {
  const clean: Record<string, TelemetryPropValue> = {};
  for (const [key, val] of Object.entries(props)) {
    if (val === undefined) continue;
    if (
      isIsolatedCabin &&
      /^(?:matrixVisitorId|visitorId|fullUrl|referrer|referrerDomain|utmSource|utmMedium|utmCampaign|utm_source|utm_medium|utm_campaign|deviceModel|deviceBrand|screenRes|timezone|userId|uid|account|wallet)$/i.test(
        key,
      )
    ) {
      continue;
    }
    if (val === null) {
      clean[key] = null;
    } else if (typeof val === 'boolean') {
      clean[key] = val;
    } else if (typeof val === 'number') {
      clean[key] = Number.isFinite(val) ? Math.round(val * 10000) / 10000 : null;
    } else if (typeof val === 'string') {
      clean[key] = scrubPiiText(val);
    }
  }
  return clean;
}

/**
 * Compliance Firewall Guard:
 * BU-02 FinMatrix modules MUST run in ISOLATED_CABIN mode and MUST specify a valid cabinId.
 * They are strictly prohibited from reading/emitting shared matrixVisitorId.
 */
export function assertComplianceFirewall(params: {
  site: string;
  bu: string;
  cabinMode: CabinMode;
  cabinId?: FinMatrixCabinId;
}): void {
  const normalizedSite = params.site.toLowerCase().replace(/-web$|-app$/, '');
  const isFinMatrix = params.bu === 'BU-02' || FINMATRIX_ISOLATED_SITES.has(normalizedSite);

  if (isFinMatrix && params.cabinMode !== 'ISOLATED_CABIN') {
    throw new Error(
      `[MatrixTelemetry Compliance Firewall] Site "${params.site}" (${params.bu}) ` +
        `must use cabinMode="ISOLATED_CABIN". Shared cross-site tracking is forbidden.`,
    );
  }

  if (params.cabinMode === 'ISOLATED_CABIN' && !params.cabinId) {
    throw new Error(
      `[MatrixTelemetry Compliance Firewall] ISOLATED_CABIN mode requires an explicit cabinId ` +
        `('itisdeal' | 'usdfirm' | 'xpayes' | 'itiscoin').`,
    );
  }
}

export function resolveIngestEndpoint(
  baseEndpoint: string,
  cabinMode: CabinMode,
  cabinId?: FinMatrixCabinId,
): string {
  const trimmed = baseEndpoint.replace(/\/+$/, '');
  if (cabinMode === 'ISOLATED_CABIN') {
    return `${trimmed}/ingest/cabin/${cabinId}`;
  }
  return `${trimmed}/ingest/matrix`;
}

export function resolveCrashEndpoint(
  baseEndpoint: string,
  cabinMode: CabinMode,
  cabinId?: FinMatrixCabinId,
): string {
  const trimmed = baseEndpoint.replace(/\/+$/, '');
  if (cabinMode === 'ISOLATED_CABIN') {
    return `${trimmed}/ingest/cabin/${cabinId}/crash`;
  }
  return `${trimmed}/ingest/crash`;
}
