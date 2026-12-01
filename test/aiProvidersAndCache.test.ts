import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import {
  evaluateAnswerWithAi,
  generateQuestionsWithAi,
  clearGeminiCooldowns
} from '../src/core/aiClient.ts';
import { createStorageStore } from '../src/core/storageModel.ts';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

describe('[HF-013, HF-014, RR-003] Multi-Provider AI, Cooldown Circuit Breaker & JD Cache', () => {
  beforeEach(() => {
    clearGeminiCooldowns();
  });

  it('routes requests to Groq OpenAI-compatible API with fast model cascade [HF-013]', async () => {
    let seenUrl = '';
    let seenAuth = '';
    const mockFetch = async (url: string, init?: RequestInit) => {
      seenUrl = url;
      const headers = (init?.headers || {}) as Record<string, string>;
      seenAuth = headers.Authorization || '';
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  score: 9,
                  strengths: ['Clear delegation explanation'],
                  missingPoints: [],
                  followUpQuestion: 'What about SharePoint 5k?'
                })
              }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await evaluateAnswerWithAi({
      provider: 'groq',
      apiKey: 'gsk_test_123',
      question: 'Explain delegation',
      seniorRubric: 'Backend query execution',
      candidateAnswer: 'Filter runs on Dataverse.',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.ok(seenUrl.startsWith('https://api.groq.com/openai/v1/chat/completions'));
    assert.strictEqual(seenAuth, 'Bearer gsk_test_123');
    assert.strictEqual(res.evaluation?.score, 9);
    assert.ok(res.modelUsed?.includes('llama'));
  });

  it('routes requests to custom OpenAI-compatible endpoint & model [HF-013]', async () => {
    let seenUrl = '';
    let seenModel = '';
    const mockFetch = async (url: string, init?: RequestInit) => {
      seenUrl = url;
      seenModel = JSON.parse(String(init?.body || '{}')).model;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  questions: [
                    {
                      question: 'Explain PCF virtual controls',
                      focusTag: '[PCF]',
                      whatInterviewerTests: 'Bundle size & React sharing',
                      seniorAnswer: 'Virtual controls share host React runtime.',
                      juniorTrap: 'Bundling separate React per control.'
                    }
                  ]
                })
              }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await generateQuestionsWithAi({
      provider: 'openai',
      apiKey: 'sk-or-test',
      customEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
      customModel: 'openai/gpt-4o-mini',
      jobTitle: 'PCF Developer',
      jobDescription: 'Build PCF React components.',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(seenUrl, 'https://openrouter.ai/api/v1/chat/completions');
    assert.strictEqual(seenModel, 'openai/gpt-4o-mini');
    assert.strictEqual(res.questions?.length, 1);
  });

  it('puts 503 Gemini models in temporary cooldown and skips them on immediate next click [RR-003]', async () => {
    let nowMs = 1_000_000;
    const calledUrls: string[] = [];

    const mockFetch = async (url: string) => {
      calledUrls.push(url);
      if (url.endsWith('/v1beta/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('gemini-3.8-flash')) {
        return new Response(JSON.stringify({ error: { message: 'High demand' } }), { status: 503 });
      }
      if (url.includes('gemini-3.5-flash-lite')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ score: 8, strengths: ['Good'], missingPoints: [], followUpQuestion: 'Next?' }) }]
                }
              }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 500 });
    };

    // Click 1: hits 3.8-flash -> 503 -> falls back to 3.5-flash-lite
    const first = await evaluateAnswerWithAi({
      provider: 'gemini',
      apiKey: 'gem-key',
      question: 'Q',
      seniorRubric: 'R',
      candidateAnswer: 'Ans',
      fetchImpl: mockFetch as typeof fetch,
      nowFn: () => nowMs
    });
    assert.strictEqual(first.ok, true);
    assert.strictEqual(first.modelUsed, 'gemini-3.5-flash-lite');

    // Click 2 (30s later, inside 2-min cooldown): should skip 3.8-flash immediately without waiting for 503
    nowMs += 30_000;
    const beforeSecond = calledUrls.length;
    const second = await evaluateAnswerWithAi({
      provider: 'gemini',
      apiKey: 'gem-key',
      question: 'Q',
      seniorRubric: 'R',
      candidateAnswer: 'Ans',
      fetchImpl: mockFetch as typeof fetch,
      nowFn: () => nowMs
    });
    assert.strictEqual(second.ok, true);
    assert.strictEqual(calledUrls.slice(beforeSecond).some((u) => u.includes('gemini-3.8-flash')), false);

    // Click 3 (3 minutes later, after cooldown expires): retries 3.8-flash first
    nowMs += 180_000;
    const beforeThird = calledUrls.length;
    await evaluateAnswerWithAi({
      provider: 'gemini',
      apiKey: 'gem-key',
      question: 'Q',
      seniorRubric: 'R',
      candidateAnswer: 'Ans',
      fetchImpl: mockFetch as typeof fetch,
      nowFn: () => nowMs
    });
    assert.ok(calledUrls[beforeThird].includes('gemini-3.8-flash'));
  });

  it('persists provider settings and per-JD cached AI questions in storageModel [HF-013 & HF-014]', () => {
    const store = createStorageStore(new MemoryStorage()) as any;
    assert.strictEqual(typeof store.getAiConfig, 'function', 'getAiConfig must exist');
    assert.strictEqual(typeof store.setAiConfig, 'function', 'setAiConfig must exist');
    assert.strictEqual(typeof store.getCachedJdQuestions, 'function', 'getCachedJdQuestions must exist');
    assert.strictEqual(typeof store.setCachedJdQuestions, 'function', 'setCachedJdQuestions must exist');

    store.setAiConfig({
      provider: 'groq',
      groqKey: 'gsk_123',
      openaiKey: 'sk_456',
      openaiEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
      openaiModel: 'openai/gpt-4o-mini'
    });
    const cfg = store.getAiConfig();
    assert.strictEqual(cfg.provider, 'groq');
    assert.strictEqual(cfg.groqKey, 'gsk_123');
    assert.strictEqual(cfg.openaiEndpoint, 'https://openrouter.ai/api/v1/chat/completions');

    store.setCachedJdQuestions('job-123', {
      modelUsed: 'llama-3.3-70b-versatile',
      questions: [{ question: 'Q1', focusTag: '[Dataverse]', whatInterviewerTests: 'Security' }]
    });
    const cached = store.getCachedJdQuestions('job-123');
    assert.strictEqual(cached.questions.length, 1);
    assert.strictEqual(cached.modelUsed, 'llama-3.3-70b-versatile');

    const backup = store.exportBackupJson();
    const store2 = createStorageStore(new MemoryStorage()) as any;
    const imported = store2.importBackupJson(backup);
    assert.strictEqual(imported.ok, true);
    const restoredCache = store2.getCachedJdQuestions('job-123');
    assert.ok(restoredCache, 'jdAiCache must round-trip through Gist/JSON backup');
    assert.strictEqual(restoredCache.questions.length, 1);
    assert.strictEqual(restoredCache.modelUsed, 'llama-3.3-70b-versatile');
  });
});
