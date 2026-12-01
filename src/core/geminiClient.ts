import type { GeminiEvaluation, GeminiGeneratedQuestion } from './types.ts';

const PRIMARY_GEMINI_MODEL = 'gemini-3.8-flash';
const STATIC_FALLBACK_MODELS = [
  'gemini-3.7-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro'
];
const MODELS_LIST_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const COOLDOWN_MS = 120_000; // 2 minutes temporary skip on 503/429 models
const DEFAULT_TIMEOUT_MS = 7_500;

const modelCooldownUntil = new Map<string, number>();

export function clearGeminiCooldowns(): void {
  modelCooldownUntil.clear();
}

interface GeminiModelEntry {
  name?: string;
  supportedGenerationMethods?: string[];
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

function buildGenerateUrl(modelId: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
}

export function extractJsonText(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : raw).trim();
}

function extractNonThoughtText(parts: GeminiPart[]): string {
  const nonThought = parts.filter((p) => !p.thought && p.text);
  const usable = nonThought.length > 0 ? nonThought : parts.filter((p) => p.text);
  return usable.map((p) => p.text || '').join('').trim();
}

function isRetryableModelIssue(status: number, message: string): boolean {
  if (status === 404 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes('high demand') ||
    lower.includes('spikes in demand') ||
    lower.includes('overloaded') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted') ||
    lower.includes('no longer available') ||
    lower.includes('not found') ||
    lower.includes('deprecated')
  );
}

/**
 * Filters and ranks live Gemini text models: active flash models descending first, then pro/other text models.
 */
export function selectFlashModelCascade(models: GeminiModelEntry[]): string[] {
  if (!Array.isArray(models) || models.length === 0) return [];

  const filtered = models
    .filter((m) => {
      const name = (m.name || '').toLowerCase();
      const supportsGen = Array.isArray(m.supportedGenerationMethods)
        ? m.supportedGenerationMethods.includes('generateContent')
        : true;
      return (
        name.includes('gemini') &&
        supportsGen &&
        !name.includes('tts') &&
        !name.includes('audio') &&
        !name.includes('image') &&
        !name.includes('imagen') &&
        !name.includes('live') &&
        !name.includes('realtime') &&
        !name.includes('embedding') &&
        !name.includes('vision-preview') &&
        !name.includes('robotics') &&
        !name.includes('computer-use') &&
        !name.includes('deep-research')
      );
    })
    .map((m) => {
      const cleanName = (m.name || '').replace(/^models\//, '');
      const isFlash = cleanName.toLowerCase().includes('flash') ? 1 : 0;
      const match = cleanName.match(/gemini-(\d+(?:\.\d+)?)/i);
      const versionNum = match ? parseFloat(match[1]) : 0;
      return { cleanName, isFlash, versionNum };
    });

  filtered.sort((a, b) => b.isFlash - a.isFlash || b.versionNum - a.versionNum);
  return Array.from(new Set(filtered.map((m) => m.cleanName)));
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function discoverLiveFlashModels(apiKey: string, fetchImpl: typeof fetch): Promise<string[]> {
  try {
    const res = await fetchWithTimeout(
      MODELS_LIST_URL,
      { method: 'GET', headers: { 'x-goog-api-key': apiKey } },
      fetchImpl,
      DEFAULT_TIMEOUT_MS
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: GeminiModelEntry[] };
    return selectFlashModelCascade(data.models || []);
  } catch {
    return [];
  }
}

function supportsZeroThinkingBudget(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return lower.includes('2.5-flash');
}

async function postGeminiPayload(
  modelId: string,
  apiKey: string,
  prompt: string,
  useZeroThinking: boolean,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<Response> {
  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    temperature: 0.3
  };
  if (useZeroThinking) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  return fetchWithTimeout(
    buildGenerateUrl(modelId),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig
      })
    },
    fetchImpl,
    timeoutMs
  );
}

export async function callGeminiJson<T>(
  apiKey: string,
  prompt: string,
  fetchImpl: typeof fetch,
  options?: {
    nowFn?: () => number;
    timeoutMs?: number;
    onProgress?: (msg: string) => void;
  }
): Promise<{ ok: boolean; data?: T; modelUsed?: string; error?: string }> {
  const key = (apiKey || '').trim();
  if (!key) {
    return { ok: false, error: 'Please add your Gemini API key in the API Key tab first.' };
  }

  const nowFn = options?.nowFn ?? (() => Date.now());
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const now = nowFn();

  const isCoolingDown = (m: string): boolean => (modelCooldownUntil.get(m) ?? 0) > now;

  // Always prefer primary model unless temporarily cooling down from a recent 503/429
  const initialCandidates = [PRIMARY_GEMINI_MODEL, ...STATIC_FALLBACK_MODELS].filter((m) => !isCoolingDown(m));
  const candidateModels: string[] = initialCandidates.length > 0 ? initialCandidates : [PRIMARY_GEMINI_MODEL];
  const triedSummary: string[] = [];
  let queriedLiveModels = false;
  let lastError = 'Failed to contact Gemini API.';

  for (let i = 0; i < candidateModels.length; i++) {
    const modelId = candidateModels[i];
    if (i > 0 && isCoolingDown(modelId)) continue;

    options?.onProgress?.(`Asking ${modelId}...`);

    try {
      const useZeroThinking = supportsZeroThinkingBudget(modelId);
      let response = await postGeminiPayload(modelId, key, prompt, useZeroThinking, fetchImpl, timeoutMs);

      // Retry cleanly without thinkingConfig if any model rejects it with HTTP 400 (except invalid API key errors)
      if (useZeroThinking && response.status === 400) {
        const cloneText = await response.clone().text().catch(() => '');
        if (!/api[_ ]?key/i.test(cloneText)) {
          response = await postGeminiPayload(modelId, key, prompt, false, fetchImpl, timeoutMs);
        }
      }

      if (response.ok) {
        const payload = (await response.json()) as {
          candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
        };
        const rawText = extractNonThoughtText(payload?.candidates?.[0]?.content?.parts || []);
        if (rawText) {
          const parsed = JSON.parse(extractJsonText(rawText)) as T;
          modelCooldownUntil.delete(modelId);
          return { ok: true, data: parsed, modelUsed: modelId };
        }
        triedSummary.push(`${modelId}:empty`);
        lastError = `Model ${modelId} returned an empty response.`;
      } else {
        let detail = '';
        try {
          const errPayload = (await response.json()) as { error?: { message?: string } };
          detail = errPayload?.error?.message ? ` — ${errPayload.error.message}` : '';
        } catch {
          // Ignore non-JSON error body
        }
        triedSummary.push(`${modelId}:${response.status}`);
        lastError = `Gemini API returned HTTP ${response.status}${detail}`;

        if (!isRetryableModelIssue(response.status, detail)) {
          return { ok: false, error: lastError };
        }
        if (response.status === 503 || response.status === 429) {
          modelCooldownUntil.set(modelId, nowFn() + COOLDOWN_MS);
        }
      }
    } catch (err) {
      const msg = err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'network';
      triedSummary.push(`${modelId}:${msg}`);
      lastError = err instanceof Error ? err.message : 'Failed to contact Gemini API.';
    }

    if (i === candidateModels.length - 1 && !queriedLiveModels) {
      queriedLiveModels = true;
      const liveModels = await discoverLiveFlashModels(key, fetchImpl);
      const nextModels = liveModels.filter((m) => m && !candidateModels.includes(m) && !isCoolingDown(m));
      candidateModels.push(...nextModels);
    }
  }

  return {
    ok: false,
    error: `${lastError} (Tried: ${triedSummary.join(', ')})`
  };
}

/**
 * Evaluates a candidate answer against a senior rubric, starting at gemini-3.8-flash per call.
 */
export async function evaluateAnswerWithGemini(params: {
  apiKey: string;
  question: string;
  seniorRubric: string;
  candidateAnswer: string;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  onProgress?: (msg: string) => void;
}): Promise<{ ok: boolean; evaluation?: GeminiEvaluation; modelUsed?: string; error?: string }> {
  if (!params.candidateAnswer.trim()) {
    return { ok: false, error: 'Type your answer before requesting AI feedback.' };
  }

  const prompt = [
    'You are a strict Microsoft Power Platform technical interviewer evaluating a candidate (3-8 years experience).',
    `Question: ${params.question}`,
    `Senior Rubric: ${params.seniorRubric}`,
    `Candidate Answer: ${params.candidateAnswer}`,
    'Return ONLY JSON with shape: { "score": number (1-10), "strengths": string[], "missingPoints": string[], "followUpQuestion": string }.'
  ].join('\n\n');

  const res = await callGeminiJson<GeminiEvaluation>(
    params.apiKey,
    prompt,
    params.fetchImpl || fetch,
    { nowFn: params.nowFn, onProgress: params.onProgress }
  );
  if (!res.ok || !res.data) return { ok: false, error: res.error };

  return {
    ok: true,
    modelUsed: res.modelUsed,
    evaluation: {
      score: Number(res.data.score) || 5,
      strengths: Array.isArray(res.data.strengths) ? res.data.strengths : [],
      missingPoints: Array.isArray(res.data.missingPoints) ? res.data.missingPoints : [],
      followUpQuestion: String(res.data.followUpQuestion || '')
    }
  };
}

/**
 * Generates tailored JD questions, starting at gemini-3.8-flash and auto-cascading on demand spikes.
 */
export async function generateQuestionsWithGemini(params: {
  apiKey: string;
  jobTitle: string;
  jobDescription: string;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  onProgress?: (msg: string) => void;
}): Promise<{ ok: boolean; questions?: GeminiGeneratedQuestion[]; modelUsed?: string; error?: string }> {
  if (!params.jobDescription.trim()) {
    return { ok: false, error: 'Paste or select a job description first.' };
  }

  const prompt = [
    'You are a Microsoft Power Platform technical interviewer.',
    `Role: ${params.jobTitle}`,
    `Job Description: ${params.jobDescription.slice(0, 3500)}`,
    'Generate 4 realistic mid-to-senior (3-8 yrs) interview questions tailored to this JD.',
    'Return ONLY JSON with shape: { "questions": [{ "question": string, "focusTag": string, "whatInterviewerTests": string, "seniorAnswer": string, "juniorTrap": string }] }.'
  ].join('\n\n');

  const res = await callGeminiJson<{ questions: GeminiGeneratedQuestion[] }>(
    params.apiKey,
    prompt,
    params.fetchImpl || fetch,
    { nowFn: params.nowFn, onProgress: params.onProgress }
  );
  if (!res.ok || !res.data) return { ok: false, error: res.error };

  return {
    ok: true,
    modelUsed: res.modelUsed,
    questions: Array.isArray(res.data.questions)
      ? res.data.questions.map((q) => ({
          question: String(q.question || ''),
          focusTag: String(q.focusTag || '[Power Platform]'),
          whatInterviewerTests: String(q.whatInterviewerTests || ''),
          seniorAnswer: String(q.seniorAnswer || q.whatInterviewerTests || ''),
          juniorTrap: String(q.juniorTrap || 'Giving a surface-level answer without trade-offs or security checks.')
        }))
      : []
  };
}
