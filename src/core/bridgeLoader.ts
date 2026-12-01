import type { PortalData, PortalJobItem, PublicProfileSummary, PublicProfilesExport } from './types.ts';

export const DEFAULT_JOB_BOT_BASE_URL = 'https://vishnu1562.github.io/Job_Bot/';
export const EXCLUDED_HUB_PROFILE_IDS = new Set(['java-backend', 'plsql-developer']);

export function filterHubProfiles(profiles: PublicProfileSummary[]): PublicProfileSummary[] {
  return (profiles || []).filter((p) => !EXCLUDED_HUB_PROFILE_IDS.has(p.id));
}

export interface BridgeResult {
  syncStatus: 'live' | 'snapshot';
  generatedAt: string;
  profiles: PublicProfileSummary[];
  jobsByProfile: Record<string, PortalJobItem[]>;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function loadBridgeData(options: {
  baseUrl?: string;
  fallbackProfiles: PublicProfilesExport;
  fallbackJobs: PortalData;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<BridgeResult> {
  const baseUrl = (options.baseUrl || DEFAULT_JOB_BOT_BASE_URL).replace(/\/?$/, '/');
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs ?? 2500;

  if (!options.fetchImpl && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      syncStatus: 'snapshot',
      generatedAt: options.fallbackJobs.generatedAt || options.fallbackProfiles.generatedAt,
      profiles: filterHubProfiles(options.fallbackProfiles.profiles),
      jobsByProfile: options.fallbackJobs.jobsByProfile
    };
  }

  try {
    const [profilesPayload, jobsPayload] = await Promise.all([
      fetchJsonWithTimeout<PublicProfilesExport>(`${baseUrl}profiles.json`, fetchImpl, timeoutMs),
      fetchJsonWithTimeout<PortalData>(`${baseUrl}jobs.json`, fetchImpl, timeoutMs)
    ]);

    const visibleProfiles = filterHubProfiles(profilesPayload?.profiles || []);
    if (visibleProfiles.length === 0 || !jobsPayload?.jobsByProfile) {
      throw new Error('Malformed bridge payload');
    }

    return {
      syncStatus: 'live',
      generatedAt: jobsPayload.generatedAt || profilesPayload.generatedAt,
      profiles: visibleProfiles,
      jobsByProfile: jobsPayload.jobsByProfile
    };
  } catch {
    return {
      syncStatus: 'snapshot',
      generatedAt: options.fallbackJobs.generatedAt || options.fallbackProfiles.generatedAt,
      profiles: filterHubProfiles(options.fallbackProfiles.profiles),
      jobsByProfile: options.fallbackJobs.jobsByProfile
    };
  }
}
