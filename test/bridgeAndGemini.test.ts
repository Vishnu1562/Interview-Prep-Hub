import { describe, it } from 'node:test';
import assert from 'node:assert';
import { filterHubProfiles, loadBridgeData } from '../src/core/bridgeLoader.ts';
import {
  evaluateAnswerWithGemini,
  generateQuestionsWithGemini
} from '../src/core/geminiClient.ts';
import type { PublicProfilesExport, PortalData } from '../src/core/types.ts';

const fallbackProfiles: PublicProfilesExport = {
  generatedAt: '2026-11-30T00:00:00Z',
  profiles: [
    {
      id: 'power-platform',
      name: 'Power Platform Job Radar',
      queryTerms: ['power apps'],
      skillTags: ['[Canvas Apps]', '[Power Automate]', '[Dataverse]'],
      accentColor: '#742774',
      experience: { minYears: 3, maxYears: 8 },
      defaultTag: '[Power Apps Developer]'
    },
    {
      id: 'full-stack',
      name: 'Full Stack Developer Job Radar',
      queryTerms: ['full stack'],
      skillTags: ['[Angular]', '[NestJS]'],
      accentColor: '#0284c7',
      experience: { minYears: 2, maxYears: 8 },
      defaultTag: '[Full Stack]'
    }
  ]
};

const fallbackJobs: PortalData = {
  generatedAt: '2026-11-30T00:00:00Z',
  totalJobsCount: 1,
  profiles: [{ id: 'power-platform', name: 'Power Platform Job Radar', jobsCount: 1 }],
  jobsByProfile: {
    'power-platform': [
      {
        id: 'snap-1',
        profileId: 'power-platform',
        title: 'Power Apps Developer',
        company: 'Snapshot Co',
        location: 'India',
        url: 'https://example.com/snap-1',
        tags: ['[Canvas Apps]'],
        source: 'snapshot',
        description: 'Snapshot job',
        scrapedAt: '2026-11-30T00:00:00Z',
        dateGroup: '2026-11-30',
        dateLabel: "Today's Batch",
        tier: 'domestic'
      }
    ]
  },
  allJobs: []
};

describe('[HF-001, HF-002, HF-009, NF-001, NF-002] Bridge Loader & Gemini Coach', () => {
  it('hydrates from live remote endpoints when available [HF-001]', async () => {
    const mockFetch = async (url: string) => {
      if (url.endsWith('profiles.json')) {
        return new Response(JSON.stringify(fallbackProfiles), { status: 200 });
      }
      return new Response(JSON.stringify(fallbackJobs), { status: 200 });
    };

    const data = await loadBridgeData({
      baseUrl: 'https://vishnu1562.github.io/Job_Bot/',
      fallbackProfiles,
      fallbackJobs,
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(data.syncStatus, 'live');
    assert.strictEqual(data.profiles.length, 2);
    assert.strictEqual(data.jobsByProfile['power-platform'].length, 1);
  });

  it('falls back cleanly to snapshot when remote fails or times out [NF-001]', async () => {
    const failingFetch = async () => {
      throw new Error('Network unreachable');
    };

    const data = await loadBridgeData({
      baseUrl: 'https://vishnu1562.github.io/Job_Bot/',
      fallbackProfiles,
      fallbackJobs,
      fetchImpl: failingFetch as unknown as typeof fetch
    });

    assert.strictEqual(data.syncStatus, 'snapshot');
    assert.strictEqual(data.profiles.length, 2);
    assert.strictEqual(data.jobsByProfile['power-platform'][0].id, 'snap-1');
  });

  it('filters out java-backend and plsql-developer while preserving power-platform and full-stack [HF-018]', async () => {
    const remoteAll4: PublicProfilesExport = {
      generatedAt: '2026-12-01T00:00:00Z',
      profiles: [
        ...fallbackProfiles.profiles,
        {
          id: 'java-backend',
          name: 'Java & Spring Boot Developer Job Radar',
          queryTerms: ['java'],
          skillTags: ['[Java]'],
          accentColor: '#ea580c',
          experience: { minYears: 2, maxYears: 6 },
          defaultTag: '[Java Developer]'
        },
        {
          id: 'plsql-developer',
          name: 'PL/SQL Developer Job Radar',
          queryTerms: ['plsql'],
          skillTags: ['[PL/SQL]'],
          accentColor: '#0d9488',
          experience: { minYears: 2, maxYears: 6 },
          defaultTag: '[PL/SQL Developer]'
        }
      ]
    };

    assert.deepStrictEqual(
      filterHubProfiles(remoteAll4.profiles).map((p) => p.id),
      ['power-platform', 'full-stack']
    );

    const mockFetch = async (url: string) => {
      if (url.endsWith('profiles.json')) {
        return new Response(JSON.stringify(remoteAll4), { status: 200 });
      }
      return new Response(JSON.stringify(fallbackJobs), { status: 200 });
    };

    const liveData = await loadBridgeData({
      baseUrl: 'https://vishnu1562.github.io/Job_Bot/',
      fallbackProfiles: remoteAll4,
      fallbackJobs,
      fetchImpl: mockFetch as typeof fetch
    });
    assert.deepStrictEqual(
      liveData.profiles.map((p) => p.id),
      ['power-platform', 'full-stack']
    );
  });

  it('rejects empty Gemini API key without making network call [NF-002]', async () => {
    let called = false;
    const res = await evaluateAnswerWithGemini({
      apiKey: '   ',
      question: 'Explain delegation',
      seniorRubric: 'Pushes filtering to backend',
      candidateAnswer: 'It filters on server',
      fetchImpl: (async () => {
        called = true;
        return new Response('{}', { status: 200 });
      }) as typeof fetch
    });

    assert.strictEqual(called, false);
    assert.strictEqual(res.ok, false);
    assert.ok(res.error?.toLowerCase().includes('api key'));
  });

  it('parses structured Gemini coaching feedback using header auth and gemini-3.8-flash [HF-009]', async () => {
    let seenHeaderKey = '';
    let seenUrl = '';
    const mockFetch = async (url: string, init?: RequestInit) => {
      seenUrl = url;
      const headers = (init?.headers || {}) as Record<string, string>;
      seenHeaderKey = headers['x-goog-api-key'] || '';
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      score: 8,
                      strengths: ['Explained backend query execution'],
                      missingPoints: ['Mention SharePoint Search() non-delegability'],
                      followUpQuestion: 'How would you handle 50,000 rows in SharePoint?'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await evaluateAnswerWithGemini({
      apiKey: 'test-gemini-key',
      question: 'Explain delegation',
      seniorRubric: 'Server-side query offloading and SharePoint limits',
      candidateAnswer: 'Canvas apps offload Filter and Sort to Dataverse.',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.ok(seenUrl.includes('models/gemini-3.8-flash:generateContent'), `Expected gemini-3.8-flash endpoint, got ${seenUrl}`);
    assert.strictEqual(seenHeaderKey, 'test-gemini-key');
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.evaluation?.score, 8);
    assert.strictEqual(res.evaluation?.strengths.length, 1);
  });

  it('generates targeted practice questions from a JD via Gemini with seniorAnswer and juniorTrap [HF-009]', async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      questions: [
                        {
                          question: 'How do you secure Power Pages Dataverse tables?',
                          focusTag: '[Power Pages]',
                          whatInterviewerTests: 'Table Permissions and Web Roles',
                          seniorAnswer: 'Use Table Permissions with Contact/Account scope bound to Web Roles.',
                          juniorTrap: 'Leaving Global scope enabled on Authenticated Users.'
                        }
                      ]
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );

    const res = await generateQuestionsWithGemini({
      apiKey: 'test-gemini-key',
      jobTitle: 'Power Pages Developer',
      jobDescription: 'Must configure Table Permissions and Liquid templates.',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.questions?.length, 1);
    assert.strictEqual(res.questions?.[0].focusTag, '[Power Pages]');
    assert.ok((res.questions?.[0] as any).seniorAnswer?.includes('Table Permissions'));
    assert.ok((res.questions?.[0] as any).juniorTrap?.includes('Global scope'));
  });

  it('auto-cascades on 503/429 using live /v1beta/models and resets to gemini-3.8-flash on next click [HF-009 & RR-002]', async () => {
    const calledUrls: string[] = [];
    let callPhase = 1;

    const mockFetch = async (url: string) => {
      calledUrls.push(url);

      if (url.endsWith('/v1beta/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.7-flash-tts', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.7-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }
            ]
          }),
          { status: 200 }
        );
      }

      if (callPhase === 1) {
        if (url.includes('gemini-3.8-flash')) {
          return new Response(JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } }), { status: 503 });
        }
        if (url.includes('gemini-3.7-flash')) {
          return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
        }
        if (url.includes('gemini-3.5-flash-lite')) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      { thought: true, text: 'internal reasoning' },
                      {
                        text: JSON.stringify({
                          score: 9,
                          strengths: ['Great answer'],
                          missingPoints: [],
                          followUpQuestion: 'What about ALM?'
                        })
                      }
                    ]
                  }
                }
              ]
            }),
            { status: 200 }
          );
        }
      }

      // Phase 2: next click must try gemini-3.8-flash FIRST again
      if (url.includes('gemini-3.8-flash')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        score: 10,
                        strengths: ['Perfect'],
                        missingPoints: [],
                        followUpQuestion: 'Done'
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200 }
        );
      }

      return new Response('{}', { status: 500 });
    };

    const first = await evaluateAnswerWithGemini({
      apiKey: 'test-key',
      question: 'Explain delegation',
      seniorRubric: 'Server-side query offloading',
      candidateAnswer: 'Delegation pushes Filter to Dataverse.',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(first.ok, true);
    assert.strictEqual(first.evaluation?.score, 9);
    assert.strictEqual((first as any).modelUsed, 'gemini-3.5-flash-lite');
    assert.strictEqual(calledUrls.some((u) => u.includes('tts')), false, 'Must skip tts models');

    callPhase = 2;
    const beforeSecond = calledUrls.length;
    const second = await evaluateAnswerWithGemini({
      apiKey: 'test-key',
      question: 'Explain delegation',
      seniorRubric: 'Server-side query offloading',
      candidateAnswer: 'Delegation pushes Filter to Dataverse.',
      fetchImpl: mockFetch as typeof fetch,
      nowFn: () => Date.now() + 180_000
    });

    assert.strictEqual(second.ok, true);
    assert.strictEqual((second as any).modelUsed, 'gemini-3.8-flash');
    assert.ok(calledUrls[beforeSecond].includes('gemini-3.8-flash'), 'Next click must reset and try primary model first');
  });

  it('fails fast on 401 unauthorized without cascading to other models [NF-002]', async () => {
    let fetchCount = 0;
    const mockFetch = async () => {
      fetchCount++;
      return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 401 });
    };

    const res = await evaluateAnswerWithGemini({
      apiKey: 'invalid-key',
      question: 'Q',
      seniorRubric: 'R',
      candidateAnswer: 'Ans',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, false);
    assert.strictEqual(fetchCount, 1, 'Must fail immediately on invalid API key without querying fallback models');
  });

  it('falls back to non-flash text models when all flash models return 503 and lists tried models on total failure [RR-002]', async () => {
    const mockFetchSuccess = async (url: string) => {
      if (url.endsWith('/v1beta/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('gemini-3.8-flash') || url.includes('flash-lite')) {
        return new Response(JSON.stringify({ error: { message: 'High demand' } }), { status: 503 });
      }
      if (url.includes('gemini-2.5-pro')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ score: 8, strengths: ['Ok'], missingPoints: [], followUpQuestion: 'Next?' }) }]
                }
              }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 503 });
    };

    const recovered = await evaluateAnswerWithGemini({
      apiKey: 'test-key',
      question: 'Q',
      seniorRubric: 'R',
      candidateAnswer: 'Ans',
      fetchImpl: mockFetchSuccess as typeof fetch
    });
    assert.strictEqual(recovered.ok, true);
    assert.strictEqual(recovered.modelUsed, 'gemini-2.5-pro');

    const always503 = async (url: string) => {
      if (url.endsWith('/v1beta/models')) {
        return new Response(JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { message: 'High demand' } }), { status: 503 });
    };
    const failed = await evaluateAnswerWithGemini({
      apiKey: 'test-key',
      question: 'Q',
      seniorRubric: 'R',
      candidateAnswer: 'Ans',
      fetchImpl: always503 as typeof fetch
    });
    assert.strictEqual(failed.ok, false);
    assert.ok(failed.error?.includes('Tried:'), `Expected tried models summary, got: ${failed.error}`);
  });

  it('retries without thinkingConfig on generic HTTP 400 INVALID_ARGUMENT and avoids sending thinkingBudget:0 to 3.x/pro models [RR-003]', async () => {
    let sawThinkingConfigOn38 = false;
    const mockFetch = async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (url.includes('gemini-3.8-flash')) {
        if (body?.generationConfig?.thinkingConfig) {
          sawThinkingConfigOn38 = true;
          return new Response(
            JSON.stringify({ error: { code: 400, message: 'Request contains an invalid argument.', status: 'INVALID_ARGUMENT' } }),
            { status: 400 }
          );
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ score: 9, strengths: ['Clean'], missingPoints: [], followUpQuestion: 'Next?' }) }] } }]
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 500 });
    };

    const res = await evaluateAnswerWithGemini({
      apiKey: 'test-key',
      question: 'Q',
      seniorRubric: 'R',
      candidateAnswer: 'Ans',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(sawThinkingConfigOn38, false, 'Should not send unsupported thinkingBudget:0 to gemini-3.8-flash');
  });
});
