import type { GeminiEvaluation, GeminiGeneratedQuestion } from './types.ts';
import { isSafeHttpUrl } from './urlUtils.ts';
import {
  clearGeminiCooldowns,
  evaluateAnswerWithGemini,
  extractJsonText,
  generateQuestionsWithGemini
} from './geminiClient.ts';

export { clearGeminiCooldowns };

export type AiProvider = 'gemini' | 'groq' | 'openai';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const DEFAULT_OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

async function callOpenAiCompatibleJson<T>(params: {
  providerLabel: string;
  endpoint: string;
  apiKey: string;
  models: string[];
  prompt: string;
  fetchImpl: typeof fetch;
  onProgress?: (msg: string) => void;
}): Promise<{ ok: boolean; data?: T; modelUsed?: string; error?: string }> {
  const key = (params.apiKey || '').trim();
  if (!key) {
    return { ok: false, error: `Please add your ${params.providerLabel} API key in the API Key tab first.` };
  }
  if (!isSafeHttpUrl(params.endpoint)) {
    return { ok: false, error: `${params.providerLabel} endpoint must start with http:// or https://.` };
  }

  let lastError = `Failed to contact ${params.providerLabel}.`;

  for (const model of params.models) {
    params.onProgress?.(`Asking ${model}...`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await params.fetchImpl(params.endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'Return strict valid JSON matching the requested schema.' },
            { role: 'user', content: params.prompt }
          ]
        })
      });

      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = json?.choices?.[0]?.message?.content || '';
        if (text) {
          return { ok: true, data: JSON.parse(extractJsonText(text)) as T, modelUsed: model };
        }
        lastError = `${model} returned an empty response.`;
      } else {
        let detail = '';
        try {
          const errBody = (await res.json()) as { error?: { message?: string } };
          detail = errBody?.error?.message ? ` — ${errBody.error.message}` : '';
        } catch {
          // Ignore non-JSON error
        }
        lastError = `${params.providerLabel} returned HTTP ${res.status}${detail}`;
        if (res.status === 401 || res.status === 403) {
          return { ok: false, error: lastError };
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : `Failed to contact ${params.providerLabel}.`;
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, error: lastError };
}

/**
 * Evaluates a candidate answer using the selected AI provider (Gemini, Groq, or OpenAI-compatible).
 */
export async function evaluateAnswerWithAi(params: {
  provider: AiProvider;
  apiKey: string;
  customEndpoint?: string;
  customModel?: string;
  question: string;
  seniorRubric: string;
  candidateAnswer: string;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  onProgress?: (msg: string) => void;
}): Promise<{ ok: boolean; evaluation?: GeminiEvaluation; modelUsed?: string; error?: string }> {
  if (params.provider === 'gemini') {
    return evaluateAnswerWithGemini(params);
  }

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

  const isGroq = params.provider === 'groq';
  const res = await callOpenAiCompatibleJson<GeminiEvaluation>({
    providerLabel: isGroq ? 'Groq' : 'OpenAI-compatible API',
    endpoint: isGroq ? GROQ_ENDPOINT : (params.customEndpoint?.trim() || DEFAULT_OPENAI_ENDPOINT),
    apiKey: params.apiKey,
    models: isGroq ? GROQ_MODELS : [params.customModel?.trim() || DEFAULT_OPENAI_MODEL],
    prompt,
    fetchImpl: params.fetchImpl || fetch,
    onProgress: params.onProgress
  });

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
 * Generates tailored JD interview questions using the selected AI provider (Gemini, Groq, or OpenAI-compatible).
 */
export async function generateQuestionsWithAi(params: {
  provider: AiProvider;
  apiKey: string;
  customEndpoint?: string;
  customModel?: string;
  jobTitle: string;
  jobDescription: string;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  onProgress?: (msg: string) => void;
}): Promise<{ ok: boolean; questions?: GeminiGeneratedQuestion[]; modelUsed?: string; error?: string }> {
  if (params.provider === 'gemini') {
    return generateQuestionsWithGemini(params);
  }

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

  const isGroq = params.provider === 'groq';
  const res = await callOpenAiCompatibleJson<{ questions: GeminiGeneratedQuestion[] }>({
    providerLabel: isGroq ? 'Groq' : 'OpenAI-compatible API',
    endpoint: isGroq ? GROQ_ENDPOINT : (params.customEndpoint?.trim() || DEFAULT_OPENAI_ENDPOINT),
    apiKey: params.apiKey,
    models: isGroq ? GROQ_MODELS : [params.customModel?.trim() || DEFAULT_OPENAI_MODEL],
    prompt,
    fetchImpl: params.fetchImpl || fetch,
    onProgress: params.onProgress
  });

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
