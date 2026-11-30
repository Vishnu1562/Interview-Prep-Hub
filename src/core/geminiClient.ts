import type { GeminiEvaluation, GeminiGeneratedQuestion } from './types.ts';

const GEMINI_MODEL = 'gemini-3.8-flash';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

function extractJsonText(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : raw).trim();
}

async function callGeminiJson<T>(
  apiKey: string,
  prompt: string,
  fetchImpl: typeof fetch
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const key = (apiKey || '').trim();
  if (!key) {
    return { ok: false, error: 'Please add your Gemini API key in AI Coach settings first.' };
  }

  try {
    const response = await fetchImpl(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.3
        }
      })
    });

    if (!response.ok) {
      let detail = '';
      try {
        const errPayload = (await response.json()) as { error?: { message?: string } };
        detail = errPayload?.error?.message ? ` — ${errPayload.error.message}` : '';
      } catch {
        // Ignore non-JSON error body
      }
      return {
        ok: false,
        error: `Gemini API returned HTTP ${response.status}${detail}`
      };
    }

    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return { ok: false, error: 'Gemini returned an empty response.' };
    }

    const parsed = JSON.parse(extractJsonText(text)) as T;
    return { ok: true, data: parsed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to contact Gemini API.'
    };
  }
}

export async function evaluateAnswerWithGemini(params: {
  apiKey: string;
  question: string;
  seniorRubric: string;
  candidateAnswer: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; evaluation?: GeminiEvaluation; error?: string }> {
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
    params.fetchImpl || fetch
  );
  if (!res.ok || !res.data) return { ok: false, error: res.error };

  return {
    ok: true,
    evaluation: {
      score: Number(res.data.score) || 5,
      strengths: Array.isArray(res.data.strengths) ? res.data.strengths : [],
      missingPoints: Array.isArray(res.data.missingPoints) ? res.data.missingPoints : [],
      followUpQuestion: String(res.data.followUpQuestion || '')
    }
  };
}

export async function generateQuestionsWithGemini(params: {
  apiKey: string;
  jobTitle: string;
  jobDescription: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; questions?: GeminiGeneratedQuestion[]; error?: string }> {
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
    params.fetchImpl || fetch
  );
  if (!res.ok || !res.data) return { ok: false, error: res.error };

  return {
    ok: true,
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
