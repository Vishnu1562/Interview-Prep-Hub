(() => {
'use strict';
// --- src/core/urlUtils.ts ---
/**
 * Validates that a URL uses an explicit http: or https: protocol.
 */
function isSafeHttpUrl(rawUrl        )          {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Escapes HTML special characters for safe DOM text interpolation.
 */
function escapeHtml(unsafe        )         {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Normalizes a comma-separated tag list or array into unique bracketed tags.
 */
function normalizeTags(tags          )           {
  const seen = new Set        ();
  const result           = [];
  for (const raw of tags) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

// --- src/core/questionEngine.ts ---
function getMasteryFor(id        , masteryMap            )                {
  return masteryMap[id] ?? 'unseen';
}

function computePercent(mastered        , confident        , total        )         {
  if (total === 0) return 0;
  return Math.round(((mastered + confident * 0.6) / total) * 100);
}

/**
 * Filters a question list by tag, difficulty, format, mastery status, and search query.
 */
function filterQuestions(
  questions                ,
  filters                       ,
  masteryMap             = {}
)                 {
  const query = (filters.query || '').trim().toLowerCase();

  return questions.filter((q) => {
    if (filters.tag && filters.tag !== 'all' && !q.tags.includes(filters.tag)) {
      return false;
    }
    if (filters.difficulty && filters.difficulty !== 'all' && q.difficulty !== filters.difficulty) {
      return false;
    }
    if (filters.format && filters.format !== 'all' && q.format !== filters.format) {
      return false;
    }
    if (filters.mastery && filters.mastery !== 'all') {
      if (getMasteryFor(q.id, masteryMap) !== filters.mastery) {
        return false;
      }
    }
    if (query) {
      const haystack = [
        q.title,
        q.question,
        q.seniorAnswer,
        q.juniorTrap,
        q.tags.join(' '),
        q.codeSnippet || ''
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Computes overall and per-tag readiness metrics from the current mastery map.
 */
function computeReadinessStats(
  questions                ,
  masteryMap             = {}
)                 {
  let mastered = 0;
  let confident = 0;
  let needsWork = 0;
  let unseen = 0;

  const byTagAcc                                                                                                            = {};

  for (const q of questions) {
    const status = getMasteryFor(q.id, masteryMap);
    if (status === 'mastered') mastered++;
    else if (status === 'confident') confident++;
    else if (status === 'needs-work') needsWork++;
    else unseen++;

    for (const tag of q.tags) {
      if (!byTagAcc[tag]) {
        byTagAcc[tag] = { total: 0, mastered: 0, confident: 0, needsWork: 0, unseen: 0 };
      }
      byTagAcc[tag].total++;
      if (status === 'mastered') byTagAcc[tag].mastered++;
      else if (status === 'confident') byTagAcc[tag].confident++;
      else if (status === 'needs-work') byTagAcc[tag].needsWork++;
      else byTagAcc[tag].unseen++;
    }
  }

  const byTag                                   = {};
  for (const [tag, counts] of Object.entries(byTagAcc)) {
    byTag[tag] = {
      tag,
      ...counts,
      readinessPercent: computePercent(counts.mastered, counts.confident, counts.total)
    };
  }

  return {
    total: questions.length,
    mastered,
    confident,
    needsWork,
    unseen,
    readinessPercent: computePercent(mastered, confident, questions.length),
    byTag
  };
}

/**
 * Returns non-mastered questions ordered by urgency: needs-work first, then unseen high-frequency.
 */
function getWeakSpotQuestions(
  questions                ,
  masteryMap             = {}
)                 {
  const rank = (q              )         => {
    const status = getMasteryFor(q.id, masteryMap);
    if (status === 'needs-work') return 0;
    if (status === 'unseen' && q.frequency === 'high') return 1;
    if (status === 'unseen') return 2;
    if (status === 'confident') return 3;
    return 4;
  };

  return questions
    .filter((q) => getMasteryFor(q.id, masteryMap) !== 'mastered')
    .sort((a, b) => rank(a) - rank(b));
}

/**
 * Validates question bank invariants: unique IDs, tags, answers, and strictly free https:// resources.
 */
function validateQuestionBank(questions                )                                       {
  const errors           = [];
  const seenIds = new Set        ();

  for (const q of questions) {
    if (!q.id || !q.id.trim()) {
      errors.push('Question has empty id');
    } else if (seenIds.has(q.id)) {
      errors.push(`Duplicate question id: ${q.id}`);
    } else {
      seenIds.add(q.id);
    }

    if (!q.profileId || !q.profileId.trim()) {
      errors.push(`Question ${q.id} missing profileId`);
    }
    if (!Array.isArray(q.tags) || q.tags.length === 0) {
      errors.push(`Question ${q.id} must have at least one tag`);
    }
    if (!q.question?.trim() || !q.seniorAnswer?.trim() || !q.juniorTrap?.trim()) {
      errors.push(`Question ${q.id} missing question, seniorAnswer, or juniorTrap`);
    }
    if (!Array.isArray(q.resources) || q.resources.length === 0) {
      errors.push(`Question ${q.id} must include at least one free reference resource`);
    } else {
      for (const r of q.resources) {
        if (r.isFree !== true) {
          errors.push(`Resource "${r.title}" on ${q.id} must have isFree: true`);
        }
        if (!isSafeHttpUrl(r.url) || !r.url.startsWith('https://')) {
          errors.push(`Resource "${r.title}" on ${q.id} must use an https:// URL`);
        }
        if (!r.title?.trim() || !r.creator?.trim()) {
          errors.push(`Resource on ${q.id} missing title or creator`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

                                     
             
               
                   
                     
                     
                     
                   
 

/**
 * Slices an array into a single page with safe page-number clamping.
 */
function paginateItems   (items     , requestedPage        , pageSize = 10)                     {
  const safeSize = Math.max(1, Math.floor(pageSize) || 10);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage) || 1));

  if (totalItems === 0) {
    return { items: [], page: 1, pageSize: 1 * safeSize, totalItems: 0, totalPages: 1, startIndex: 0, endIndex: 0 };
  }

  const zeroStart = (page - 1) * safeSize;
  const slice = items.slice(zeroStart, zeroStart + safeSize);
  return {
    items: slice,
    page,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex: zeroStart + 1,
    endIndex: zeroStart + slice.length
  };
}

/**
 * Formats a dense senior answer into clean, scannable bullet points.
 */
function formatAnswerPoints(answer        )           {
  const trimmed = (answer || '').trim();
  if (!trimmed) return [];

  if (/\(\d+\)\s*/.test(trimmed)) {
    return trimmed
      .split(/\s*(?=\(\d+\)\s*)/)
      .map((part) => part.replace(/^\(\d+\)\s*/, '').replace(/[;\s]+$/, '').trim())
      .filter((part) => part.length > 0);
  }

  const sentences = trimmed
    .split(/(?<=[.!?])\s+(?=[A-Z(])/)
    .map((s) => s.trim())
    .filter(Boolean);

  return sentences.length > 0 ? sentences : [trimmed];
}

// --- src/core/jdMatcher.ts ---
const DEFAULT_SKILL_PATTERNS                     = [
  { tag: '[Canvas Apps]', patterns: [/\bcanvas\s*apps?\b/i, /\bpower\s*fx\b/i, /\bdelegation\b/i, /\bapp\.formulas\b/i] },
  { tag: '[Power Automate]', patterns: [/\bpower\s*automate\b/i, /\bcloud\s*flow\b/i, /\btrigger\s*condition/i, /\bapply\s*to\s*each\b/i, /\bodata\b/i] },
  { tag: '[Dataverse]', patterns: [/\bdataverse\b/i, /\bcommon\s*data\s*service\b/i, /\bcds\b/i, /\bplug-?ins?\b/i, /\bbusiness\s*units?\b/i] },
  { tag: '[SharePoint Online]', patterns: [/\bsharepoint\b/i, /\bspo\b/i, /\bsharegate\b/i, /\blist\s*view\s*threshold\b/i] },
  { tag: '[M365 / PL-400]', patterns: [/\bpl-?\s*400\b/i, /\bpl-?\s*600\b/i, /\bm365\b/i, /\bmicrosoft\s*365\b/i, /\balm\b/i, /\bmanaged\s*solution/i, /\bconnection\s*reference/i, /\bcoe\b/i, /\bdlp\b/i] },
  { tag: '[Copilot Studio]', patterns: [/\bcopilot\s*studio\b/i, /\bpower\s*virtual\s*agents?\b/i, /\bpva\b/i, /\bgenerative\s*answers\b/i] },
  { tag: '[Model-Driven]', patterns: [/\bmodel[\s-]*driven\b/i, /\bbusiness\s*process\s*flow\b/i, /\bxrm\.webapi\b/i, /\bformcontext\b/i] },
  { tag: '[Power Pages]', patterns: [/\bpower\s*pages?\b/i, /\bpower\s*portals?\b/i, /\btable\s*permissions?\b/i, /\bweb\s*roles?\b/i, /\bliquid\b/i] },
  { tag: '[PCF]', patterns: [/\bpcf\b/i, /\bcomponent\s*framework\b/i, /\bupdateview\b/i, /\bcustom\s*connector/i] },
  { tag: '[Dynamics 365]', patterns: [/\bdynamics\s*365\b/i, /\bd365\b/i, /\bdynamics\s*crm\b/i] },
  { tag: '[Java]', patterns: [/\bjava\b(?!script)/i] },
  { tag: '[Spring Boot]', patterns: [/\bspring\s*boot\b/i] },
  { tag: '[Angular]', patterns: [/\bangular\b/i] },
  { tag: '[NestJS]', patterns: [/\bnestjs\b/i, /\bnest\.js\b/i] },
  { tag: '[.NET]', patterns: [/(?:^|\s)\.net\b/i, /\bdotnet\b/i, /\bc#\b/i] },
  { tag: '[PL/SQL]', patterns: [/\bpl\/?sql\b/i] }
];

function escapeRegex(value        )         {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function extractSkillsFromText(text        , allowedTags           = [])           {
  if (!text || typeof text !== 'string') return [];

  const matched = new Set        ();
  const allowedSet = allowedTags.length > 0 ? new Set(allowedTags) : null;

  for (const rule of DEFAULT_SKILL_PATTERNS) {
    if (allowedSet && !allowedSet.has(rule.tag)) continue;
    if (rule.patterns.some((rx) => rx.test(text))) {
      matched.add(rule.tag);
    }
  }

  for (const tag of allowedTags) {
    if (matched.has(tag)) continue;
    const bare = tag.replace(/^\[|\]$/g, '').trim();
    if (!bare || bare.length < 3) continue;
    const rx = new RegExp(`\\b${escapeRegex(bare)}\\b`, 'i');
    if (rx.test(text)) {
      matched.add(tag);
    }
  }

  return Array.from(matched);
}
function computeTagDemandHeatmap(
  jobs                 ,
  candidateTags          
)                  {
  const total = jobs.length;
  const counts = new Map                ();

  for (const tag of candidateTags) {
    counts.set(tag, 0);
  }

  for (const job of jobs) {
    const jobTagSet = new Set        (job.tags || []);
    const fromText = extractSkillsFromText(`${job.title} ${job.description}`, candidateTags);
    for (const t of fromText) {
      jobTagSet.add(t);
    }
    for (const t of jobTagSet) {
      if (candidateTags.length === 0 || counts.has(t)) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({
      tag,
      count,
      percent: total === 0 ? 0 : Math.round((count / total) * 100)
    }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
function matchJobToQuestions(
  input                                                                  ,
  questions                ,
  profileTags           = []
)                {
  const combinedText = `${input.title || ''} ${input.description || ''}`;
  const detectedSet = new Set        (input.existingTags || []);

  for (const extracted of extractSkillsFromText(combinedText, profileTags)) {
    detectedSet.add(extracted);
  }

  const detectedTags = Array.from(detectedSet);
  const lowerWords = combinedText
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((w) => w.length >= 4);
  const wordSet = new Set(lowerWords);

  const ranked                        = [];

  for (const q of questions) {
    const matchedTags = q.tags.filter((t) => detectedSet.has(t));
    if (matchedTags.length === 0) continue;

    let score = matchedTags.length * 10;
    if (q.frequency === 'high') score += 3;

    const qText = `${q.title} ${q.question}`.toLowerCase();
    for (const word of wordSet) {
      if (qText.includes(word)) {
        score += 1;
      }
    }

    ranked.push({ question: q, score, matchedTags });
  }

  ranked.sort((a, b) => b.score - a.score || a.question.title.localeCompare(b.question.title));

  const coveredTagSet = new Set(ranked.flatMap((r) => r.matchedTags));
  const uncoveredTags = detectedTags.filter((t) => !coveredTagSet.has(t));

  return {
    detectedTags,
    matchedQuestions: ranked,
    uncoveredTags
  };
}

// --- src/core/storageModel.ts ---
const KEYS = {
  mastery: 'iph_mastery_v1',
  bookmarks: 'iph_bookmarks_v1',
  retros: 'iph_retros_v1',
  customQuestions: 'iph_custom_qns_v1',
  geminiKey: 'iph_gemini_key_v1',
  aiConfig: 'iph_ai_config_v1',
  jdAiCache: 'iph_jd_ai_cache_v1',
  gistToken: 'iph_gist_token_v1',
  gistId: 'iph_gist_id_v1',
  theme: 'iph_theme_v1',
  bridgeUrl: 'iph_bridge_url_v1'
};
function createStorageStore(storage              ) {
  const memoryFallback = new Map                ();

  const readRaw = (key        )                => {
    try {
      if (storage) {
        const val = storage.getItem(key);
        if (val !== null) return val;
      }
    } catch {
      // Fall back to in-memory store in restricted browser environments
    }
    return memoryFallback.get(key) ?? null;
  };

  const writeRaw = (key        , value        )       => {
    memoryFallback.set(key, value);
    try {
      storage?.setItem(key, value);
    } catch {
      // Ignore quota/security storage failures
    }
  };

  const removeRaw = (key        )       => {
    memoryFallback.delete(key);
    try {
      storage?.removeItem(key);
    } catch {
      // Ignore security errors
    }
  };

  const readJson =    (key        , fallback   )    => {
    const raw = readRaw(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw)     ;
    } catch {
      return fallback;
    }
  };

  const getMasteryMap = ()             => readJson            (KEYS.mastery, {});

  const setMastery = (questionId        , status               )             => {
    const map = getMasteryMap();
    map[questionId] = status;
    writeRaw(KEYS.mastery, JSON.stringify(map));
    return map;
  };

  const getAllBookmarks = ()                     =>
    readJson                    (KEYS.bookmarks, []);

  const getBookmarks = (questionId        )                     =>
    getAllBookmarks().filter((b) => b.questionId === questionId);

  const addBookmark = (
    questionId        ,
    input                                              
  )                                                               => {
    const title = (input.title || '').trim();
    const url = (input.url || '').trim();
    const note = (input.note || '').trim();

    if (!title) {
      return { ok: false, error: 'Resource title is required.' };
    }
    if (!isSafeHttpUrl(url)) {
      return { ok: false, error: 'URL must start with http:// or https://.' };
    }

    const bookmark                   = {
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      questionId,
      title,
      url,
      note,
      createdAt: new Date().toISOString()
    };

    const list = getAllBookmarks();
    list.unshift(bookmark);
    writeRaw(KEYS.bookmarks, JSON.stringify(list));
    return { ok: true, bookmark };
  };

  const removeBookmark = (id        )       => {
    const filtered = getAllBookmarks().filter((b) => b.id !== id);
    writeRaw(KEYS.bookmarks, JSON.stringify(filtered));
  };

  const getRetros = ()               => readJson              (KEYS.retros, []);

  const addRetro = (input   
                    
                  
                   
                                
                   
                     
                  
   )                                                      => {
    const company = (input.company || '').trim();
    const question = (input.question || '').trim();
    const rating = Number(input.rating);

    if (!company) return { ok: false, error: 'Company name is required.' };
    if (!question) return { ok: false, error: 'Question text is required.' };
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return { ok: false, error: 'Self-rating must be between 1 and 5.' };
    }

    const entry             = {
      id: `retro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      company,
      round: (input.round || 'Technical').trim(),
      tags: Array.isArray(input.tags) ? input.tags : [],
      difficulty: input.difficulty === 'mid' ? 'mid' : 'senior',
      rating,
      question,
      notes: (input.notes || '').trim(),
      createdAt: new Date().toISOString()
    };

    const list = getRetros();
    list.unshift(entry);
    writeRaw(KEYS.retros, JSON.stringify(list));
    return { ok: true, entry };
  };

  const deleteRetro = (id        )       => {
    const filtered = getRetros().filter((r) => r.id !== id);
    writeRaw(KEYS.retros, JSON.stringify(filtered));
  };

  const getCustomQuestions = (profileId         )                 => {
    const all = readJson                (KEYS.customQuestions, []);
    return profileId ? all.filter((q) => q.profileId === profileId) : all;
  };

  const addCustomQuestion = (input   
                      
                  
                   
                                 
                            
                     
                          
                        
                         
   )                                                           => {
    const questionText = (input.question || '').trim();
    const title = (input.title || questionText.slice(0, 72)).trim();
    if (!questionText || !title) {
      return { ok: false, error: 'Question text is required.' };
    }

    const tags = Array.isArray(input.tags) && input.tags.length > 0 ? input.tags : ['[Power Apps Developer]'];
    const item               = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      profileId: input.profileId || 'power-platform',
      title,
      tags,
      difficulty: input.difficulty === 'mid' ? 'mid' : 'senior',
      format: input.format || 'concept',
      frequency: 'high',
      question: questionText,
      seniorAnswer: (input.seniorAnswer || 'Add your senior-level answer notes or practice with AI Coach.').trim(),
      juniorTrap: (input.juniorTrap || 'Avoid surface-level answers without trade-offs, security, or limits.').trim(),
      resources: [],
      isCustom: true,
      sourceLabel: (input.sourceLabel || 'Custom').trim()
    };

    const all = getCustomQuestions();
    const duplicate = all.find(
      (q) => q.profileId === item.profileId && q.question.toLowerCase() === item.question.toLowerCase()
    );
    if (duplicate) {
      return { ok: false, error: 'This question is already in your Study Bank.' };
    }

    all.unshift(item);
    writeRaw(KEYS.customQuestions, JSON.stringify(all));
    return { ok: true, question: item };
  };

  const deleteCustomQuestion = (id        )       => {
    const filtered = getCustomQuestions().filter((q) => q.id !== id);
    writeRaw(KEYS.customQuestions, JSON.stringify(filtered));
  };

  const getAllJdAiCache = ()                                         =>
    readJson                                        (KEYS.jdAiCache, {});

  const exportBackupJson = ()         => {
    const payload                = {
      version: 1,
      exportedAt: new Date().toISOString(),
      mastery: getMasteryMap(),
      bookmarks: getAllBookmarks(),
      retros: getRetros(),
      customQuestions: getCustomQuestions(),
      jdAiCache: getAllJdAiCache()
    };
    return JSON.stringify(payload, null, 2);
  };

  const importBackupJson = (rawJson        )                                                           => {
    let parsed         ;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax.' };
    }

    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup payload must be a JSON object.' };
    }

    const obj = parsed                          ;
    if (!Array.isArray(obj.retros)) {
      return { ok: false, error: 'Backup payload must include a retros array.' };
    }

    for (const r of obj.retros) {
      if (
        !r ||
        typeof r.company !== 'string' ||
        !r.company.trim() ||
        typeof r.question !== 'string' ||
        !r.question.trim() ||
        typeof r.rating !== 'number' ||
        r.rating < 1 ||
        r.rating > 5
      ) {
        return { ok: false, error: 'Malformed retro entry found in backup.' };
      }
    }

    if (obj.bookmarks !== undefined) {
      if (!Array.isArray(obj.bookmarks)) {
        return { ok: false, error: 'Bookmarks field must be an array.' };
      }
      for (const b of obj.bookmarks) {
        if (!b || typeof b.title !== 'string' || !isSafeHttpUrl(b.url)) {
          return { ok: false, error: 'Malformed or unsafe bookmark URL in backup.' };
        }
      }
    }

    writeRaw(KEYS.retros, JSON.stringify(obj.retros));
    if (obj.mastery && typeof obj.mastery === 'object') {
      writeRaw(KEYS.mastery, JSON.stringify(obj.mastery));
    }
    if (obj.bookmarks) {
      writeRaw(KEYS.bookmarks, JSON.stringify(obj.bookmarks));
    }
    if (Array.isArray(obj.customQuestions)) {
      const validCustom = obj.customQuestions.filter(
        (q) => q && typeof q.id === 'string' && typeof q.question === 'string' && q.question.trim().length > 0
      );
      writeRaw(KEYS.customQuestions, JSON.stringify(validCustom));
    }
    if (obj.jdAiCache && typeof obj.jdAiCache === 'object' && !Array.isArray(obj.jdAiCache)) {
      const sanitizedCache                                         = {};
      for (const [k, v] of Object.entries(obj.jdAiCache)) {
        if (v && Array.isArray(v.questions)) {
          sanitizedCache[k] = v;
        }
      }
      writeRaw(KEYS.jdAiCache, JSON.stringify(sanitizedCache));
    }
    return { ok: true, importedRetros: obj.retros.length };
  };

  const getGeminiKey = ()         => readRaw(KEYS.geminiKey) || '';
  const setGeminiKey = (key        )       => {
    const trimmed = (key || '').trim();
    if (!trimmed) removeRaw(KEYS.geminiKey);
    else writeRaw(KEYS.geminiKey, trimmed);
  };

  const getAiConfig = ()                => {
    const saved = readJson                        (KEYS.aiConfig, {});
    return {
      provider: saved.provider === 'groq' || saved.provider === 'openai' ? saved.provider : 'gemini',
      geminiKey: saved.geminiKey ?? getGeminiKey(),
      groqKey: saved.groqKey || '',
      openaiKey: saved.openaiKey || '',
      openaiEndpoint: saved.openaiEndpoint || 'https://api.openai.com/v1/chat/completions',
      openaiModel: saved.openaiModel || 'gpt-4o-mini'
    };
  };

  const setAiConfig = (next                        )                => {
    const curr = getAiConfig();
    const merged                = {
      provider: next.provider === 'groq' || next.provider === 'openai' || next.provider === 'gemini' ? next.provider : curr.provider,
      geminiKey: next.geminiKey !== undefined ? next.geminiKey.trim() : curr.geminiKey,
      groqKey: next.groqKey !== undefined ? next.groqKey.trim() : curr.groqKey,
      openaiKey: next.openaiKey !== undefined ? next.openaiKey.trim() : curr.openaiKey,
      openaiEndpoint: next.openaiEndpoint !== undefined ? next.openaiEndpoint.trim() : curr.openaiEndpoint,
      openaiModel: next.openaiModel !== undefined ? next.openaiModel.trim() : curr.openaiModel
    };
    if (merged.geminiKey !== undefined) {
      setGeminiKey(merged.geminiKey);
    }
    writeRaw(KEYS.aiConfig, JSON.stringify(merged));
    return merged;
  };

  const getCachedJdQuestions = (cacheKey        )                                => {
    if (!cacheKey) return null;
    const map = readJson                                        (KEYS.jdAiCache, {});
    return map[cacheKey] || null;
  };

  const setCachedJdQuestions = (cacheKey        , entry                        )       => {
    if (!cacheKey) return;
    const map = readJson                                        (KEYS.jdAiCache, {});
    map[cacheKey] = {
      modelUsed: entry.modelUsed,
      questions: entry.questions,
      cachedAt: new Date().toISOString()
    };
    const keys = Object.keys(map);
    if (keys.length > 25) {
      delete map[keys[0]];
    }
    writeRaw(KEYS.jdAiCache, JSON.stringify(map));
  };

  const getGistToken = ()         => readRaw(KEYS.gistToken) || '';
  const setGistToken = (token        )       => {
    const trimmed = (token || '').trim();
    if (!trimmed) removeRaw(KEYS.gistToken);
    else writeRaw(KEYS.gistToken, trimmed);
  };

  const getGistId = ()         => readRaw(KEYS.gistId) || '';
  const setGistId = (id        )       => {
    const trimmed = (id || '').trim();
    if (!trimmed) removeRaw(KEYS.gistId);
    else writeRaw(KEYS.gistId, trimmed);
  };

  const getTheme = ()                   => (readRaw(KEYS.theme) === 'light' ? 'light' : 'dark');
  const setTheme = (theme                  )       => writeRaw(KEYS.theme, theme);

  const getBridgeUrl = (defaultUrl        )         => readRaw(KEYS.bridgeUrl) || defaultUrl;
  const setBridgeUrl = (url        )       => writeRaw(KEYS.bridgeUrl, url.trim());

  return {
    getMasteryMap,
    setMastery,
    getAllBookmarks,
    getBookmarks,
    addBookmark,
    removeBookmark,
    getRetros,
    addRetro,
    deleteRetro,
    getCustomQuestions,
    addCustomQuestion,
    deleteCustomQuestion,
    exportBackupJson,
    importBackupJson,
    getGeminiKey,
    setGeminiKey,
    getAiConfig,
    setAiConfig,
    getCachedJdQuestions,
    setCachedJdQuestions,
    getGistToken,
    setGistToken,
    getGistId,
    setGistId,
    getTheme,
    setTheme,
    getBridgeUrl,
    setBridgeUrl
  };
}

// --- src/core/bridgeLoader.ts ---
const DEFAULT_JOB_BOT_BASE_URL = 'https://vishnu1562.github.io/Job_Bot/';
const EXCLUDED_HUB_PROFILE_IDS = new Set(['java-backend', 'plsql-developer']);
function filterHubProfiles(profiles                        )                         {
  return (profiles || []).filter((p) => !EXCLUDED_HUB_PROFILE_IDS.has(p.id));
}

                               
                                  
                      
                                   
                                                 
 

async function fetchJsonWithTimeout   (
  url        ,
  fetchImpl              ,
  timeoutMs        
)             {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json())     ;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function loadBridgeData(options   
                   
                                         
                           
                           
                     
 )                        {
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
      fetchJsonWithTimeout                      (`${baseUrl}profiles.json`, fetchImpl, timeoutMs),
      fetchJsonWithTimeout            (`${baseUrl}jobs.json`, fetchImpl, timeoutMs)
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

// --- src/core/geminiClient.ts ---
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

const modelCooldownUntil = new Map                ();
function clearGeminiCooldowns()       {
  modelCooldownUntil.clear();
}

                            
                
                                        
 

                      
                
                    
 

function buildGenerateUrl(modelId        )         {
  return `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
}
function extractJsonText(raw        )         {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : raw).trim();
}

function extractNonThoughtText(parts              )         {
  const nonThought = parts.filter((p) => !p.thought && p.text);
  const usable = nonThought.length > 0 ? nonThought : parts.filter((p) => p.text);
  return usable.map((p) => p.text || '').join('').trim();
}

function isRetryableModelIssue(status        , message        )          {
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
function selectFlashModelCascade(models                    )           {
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
  url        ,
  init             ,
  fetchImpl              ,
  timeoutMs        
)                    {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function discoverLiveFlashModels(apiKey        , fetchImpl              )                    {
  try {
    const res = await fetchWithTimeout(
      MODELS_LIST_URL,
      { method: 'GET', headers: { 'x-goog-api-key': apiKey } },
      fetchImpl,
      DEFAULT_TIMEOUT_MS
    );
    if (!res.ok) return [];
    const data = (await res.json())                                   ;
    return selectFlashModelCascade(data.models || []);
  } catch {
    return [];
  }
}

function supportsZeroThinkingBudget(modelId        )          {
  const lower = modelId.toLowerCase();
  return lower.includes('2.5-flash');
}

async function postGeminiPayload(
  modelId        ,
  apiKey        ,
  prompt        ,
  useZeroThinking         ,
  fetchImpl              ,
  timeoutMs        
)                    {
  const generationConfig                          = {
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
async function callGeminiJson   (
  apiKey        ,
  prompt        ,
  fetchImpl              ,
  options    
                         
                       
                                       
   
)                                                                         {
  const key = (apiKey || '').trim();
  if (!key) {
    return { ok: false, error: 'Please add your Gemini API key in the API Key tab first.' };
  }

  const nowFn = options?.nowFn ?? (() => Date.now());
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const now = nowFn();

  const isCoolingDown = (m        )          => (modelCooldownUntil.get(m) ?? 0) > now;

  // Always prefer primary model unless temporarily cooling down from a recent 503/429
  const initialCandidates = [PRIMARY_GEMINI_MODEL, ...STATIC_FALLBACK_MODELS].filter((m) => !isCoolingDown(m));
  const candidateModels           = initialCandidates.length > 0 ? initialCandidates : [PRIMARY_GEMINI_MODEL];
  const triedSummary           = [];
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
        const payload = (await response.json())     
                                                                     
         ;
        const rawText = extractNonThoughtText(payload?.candidates?.[0]?.content?.parts || []);
        if (rawText) {
          const parsed = JSON.parse(extractJsonText(rawText))     ;
          modelCooldownUntil.delete(modelId);
          return { ok: true, data: parsed, modelUsed: modelId };
        }
        triedSummary.push(`${modelId}:empty`);
        lastError = `Model ${modelId} returned an empty response.`;
      } else {
        let detail = '';
        try {
          const errPayload = (await response.json())                                    ;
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
async function evaluateAnswerWithGemini(params   
                 
                   
                       
                          
                           
                       
                                     
 )                                                                                              {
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

  const res = await callGeminiJson                  (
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
async function generateQuestionsWithGemini(params   
                 
                   
                         
                           
                       
                                     
 )                                                                                                      {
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

  const res = await callGeminiJson                                          (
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

// --- src/core/aiClient.ts ---
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const DEFAULT_OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

async function callOpenAiCompatibleJson   (params   
                        
                   
                 
                   
                 
                          
                                     
 )                                                                         {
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
        const json = (await res.json())     
                                                              
         ;
        const text = json?.choices?.[0]?.message?.content || '';
        if (text) {
          return { ok: true, data: JSON.parse(extractJsonText(text))     , modelUsed: model };
        }
        lastError = `${model} returned an empty response.`;
      } else {
        let detail = '';
        try {
          const errBody = (await res.json())                                    ;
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
async function evaluateAnswerWithAi(params   
                       
                 
                          
                       
                   
                       
                          
                           
                       
                                     
 )                                                                                              {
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
  const res = await callOpenAiCompatibleJson                  ({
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
async function generateQuestionsWithAi(params   
                       
                 
                          
                       
                   
                         
                           
                       
                                     
 )                                                                                                      {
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
  const res = await callOpenAiCompatibleJson                                          ({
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

// --- src/core/gistSyncClient.ts ---
const GIST_BACKUP_FILENAME = 'interview-prep-hub-backup.json';

const GITHUB_GISTS_API = 'https://api.github.com/gists';

                           
                    
                   
                      
 

                      
             
                                          
 

function buildGithubHeaders(token        )                         {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

function formatGithubError(status        )         {
  if (status === 401 || status === 403) {
    return `GitHub rejected the token (HTTP ${status}). Verify your token has Gists read & write access.`;
  }
  return `GitHub Gist API returned HTTP ${status}.`;
}

async function findBackupGist(
  token        ,
  fetchFn              
)                                                              {
  const res = await fetchFn(`${GITHUB_GISTS_API}?per_page=100`, {
    method: 'GET',
    headers: buildGithubHeaders(token)
  });

  if (!res.ok) {
    return { ok: false, error: formatGithubError(res.status) };
  }

  const gists = (await res.json())                ;
  const found = Array.isArray(gists)
    ? gists.find((g) => Boolean(g?.files?.[GIST_BACKUP_FILENAME]))
    : undefined;
  return { ok: true, gist: found };
}

async function patchGist(
  token        ,
  gistId        ,
  backupJson        ,
  fetchFn              
)                                                                            {
  const res = await fetchFn(`${GITHUB_GISTS_API}/${encodeURIComponent(gistId)}`, {
    method: 'PATCH',
    headers: buildGithubHeaders(token),
    body: JSON.stringify({
      description: 'Interview Prep Hub — Personal Study & Retro Backup',
      files: {
        [GIST_BACKUP_FILENAME]: { content: backupJson }
      }
    })
  });

  if (!res.ok) {
    return { ok: false, status: res.status, error: formatGithubError(res.status) };
  }
  const updated = (await res.json())                   ;
  return { ok: true, status: res.status, gistId: updated.id || gistId };
}

/**
 * Saves backup JSON into an auto-discovered (or newly created) secret GitHub Gist.
 */
async function saveBackupToGist(params   
                
                     
                        
                           
 )                                                                               {
  const token = (params.token || '').trim();
  if (!token) {
    return { ok: false, error: 'Please paste your GitHub Gist token first.' };
  }

  const fetchFn = params.fetchImpl || fetch;

  try {
    if (params.cachedGistId?.trim()) {
      const patched = await patchGist(token, params.cachedGistId.trim(), params.backupJson, fetchFn);
      if (patched.ok) {
        return { ok: true, gistId: patched.gistId, created: false };
      }
      if (patched.status !== 404) {
        return { ok: false, error: patched.error };
      }
    }

    const search = await findBackupGist(token, fetchFn);
    if (!search.ok) return { ok: false, error: search.error };

    if (search.gist?.id) {
      const patched = await patchGist(token, search.gist.id, params.backupJson, fetchFn);
      if (!patched.ok) return { ok: false, error: patched.error };
      return { ok: true, gistId: patched.gistId, created: false };
    }

    const createRes = await fetchFn(GITHUB_GISTS_API, {
      method: 'POST',
      headers: buildGithubHeaders(token),
      body: JSON.stringify({
        description: 'Interview Prep Hub — Personal Study & Retro Backup',
        public: false,
        files: {
          [GIST_BACKUP_FILENAME]: { content: params.backupJson }
        }
      })
    });

    if (!createRes.ok) {
      return { ok: false, error: formatGithubError(createRes.status) };
    }

    const created = (await createRes.json())                   ;
    return { ok: true, gistId: created.id, created: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Cloud sync failed: ${err.message}` : 'Cloud sync failed.'
    };
  }
}

/**
 * Finds and loads the personal backup JSON from the user's GitHub Gist account.
 */
async function loadBackupFromGist(params   
                
                           
 )                                                                                 {
  const token = (params.token || '').trim();
  if (!token) {
    return { ok: false, error: 'Please paste your GitHub Gist token first.' };
  }

  const fetchFn = params.fetchImpl || fetch;

  try {
    const search = await findBackupGist(token, fetchFn);
    if (!search.ok) return { ok: false, error: search.error };
    if (!search.gist?.id) {
      return { ok: false, error: 'No cloud backup Gist found yet. Click "Save to Cloud" on your primary device first.' };
    }

    let file = search.gist.files?.[GIST_BACKUP_FILENAME];
    if (!file?.content || file.truncated) {
      const fullRes = await fetchFn(`${GITHUB_GISTS_API}/${encodeURIComponent(search.gist.id)}`, {
        method: 'GET',
        headers: buildGithubHeaders(token)
      });
      if (!fullRes.ok) {
        return { ok: false, error: formatGithubError(fullRes.status) };
      }
      const fullGist = (await fullRes.json())              ;
      file = fullGist.files?.[GIST_BACKUP_FILENAME];
    }

    if (!file?.content) {
      return { ok: false, error: 'Backup Gist was found, but its file content is empty.' };
    }

    return { ok: true, gistId: search.gist.id, backupJson: file.content };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Cloud load failed: ${err.message}` : 'Cloud load failed.'
    };
  }
}

// --- src/client/app.ts ---
const THEME_KEY = 'interview_prep_hub_theme';

function initApp()       {
  const bootstrapEl = document.getElementById('bootstrap-data');
  if (!bootstrapEl?.textContent) return;

  const bootstrap = JSON.parse(bootstrapEl.textContent)                    ;
  const store = createStorageStore(typeof window !== 'undefined' ? window.localStorage : null);

  let profiles                         = filterHubProfiles(bootstrap.fallbackProfiles.profiles);
  let jobsByProfile                                  = bootstrap.fallbackJobs.jobsByProfile;
  let activeProfileId = 'power-platform';
  let activeTab = 'arena';
  let weakSpotMode = false;
  let currentPage = 1;
  let pageSize = 10;
  let activeStudyId = '';
  let returnToStudyId = '';
  let activeStudyTab                                             = 'answer';
  let showBookmarkForm = false;
  const followUpProgress = new Map                ();
  let lastAiQuestions                            = [];
  let selectedJobId = '';

  const el = {
    syncBadge: document.getElementById('sync-badge')               ,
    retrySyncBtn: document.getElementById('retry-sync-btn')                     ,
    profileSelect: document.getElementById('profile-select')                     ,
    themeToggle: document.getElementById('theme-toggle')                     ,
    profileBandBadge: document.getElementById('profile-band-badge')               ,
    heroTitle: document.getElementById('hero-title')               ,
    heroSubtitle: document.getElementById('hero-subtitle')               ,
    kpiReadiness: document.getElementById('kpi-readiness')               ,
    kpiMastered: document.getElementById('kpi-mastered')               ,
    kpiNeedsWork: document.getElementById('kpi-needs-work')               ,
    kpiJobsCount: document.getElementById('kpi-jobs-count')               ,
    readinessBars: document.getElementById('readiness-bars')               ,
    searchInput: document.getElementById('search-input')                    ,
    filterTag: document.getElementById('filter-tag')                     ,
    filterDifficulty: document.getElementById('filter-difficulty')                     ,
    filterFormat: document.getElementById('filter-format')                     ,
    filterMastery: document.getElementById('filter-mastery')                     ,
    drillWeakBtn: document.getElementById('drill-weak-btn')                     ,
    resetFiltersBtn: document.getElementById('reset-filters-btn')                     ,
    arenaMeta: document.getElementById('arena-results-meta')               ,
    pageSizeSelect: document.getElementById('page-size-select')                     ,
    questionsContainer: document.getElementById('questions-container')               ,
    paginationBar: document.getElementById('pagination-bar')               ,
    studyDrawer: document.getElementById('study-drawer')               ,
    studyBadges: document.getElementById('study-badges')               ,
    studyTitle: document.getElementById('study-title')               ,
    studyPrevBtn: document.getElementById('study-prev-btn')                     ,
    studyNextBtn: document.getElementById('study-next-btn')                     ,
    closeStudyDrawerBtn: document.getElementById('close-study-drawer-btn')                     ,
    studyQuestionText: document.getElementById('study-question-text')               ,
    studyMasteryPills: document.getElementById('study-mastery-pills')               ,
    studyTabAnswer: document.getElementById('study-tab-answer')                     ,
    studyTabFollowups: document.getElementById('study-tab-followups')                     ,
    studyTabLinks: document.getElementById('study-tab-links')                     ,
    studyTabCoach: document.getElementById('study-tab-coach')                     ,
    studyPanelAnswer: document.getElementById('study-panel-answer')               ,
    studyPanelFollowups: document.getElementById('study-panel-followups')               ,
    studyPanelLinks: document.getElementById('study-panel-links')               ,
    studyPanelCoach: document.getElementById('study-panel-coach')               ,
    studyCoachKeyBadge: document.getElementById('study-coach-key-badge')               ,
    studyCoachOpenKeyBtn: document.getElementById('study-coach-open-key-btn')                     ,
    studyCoachAnswerInput: document.getElementById('study-coach-answer-input')                       ,
    studyCoachSubmitBtn: document.getElementById('study-coach-submit-btn')                     ,
    studyCoachOutput: document.getElementById('study-coach-output')               ,
    jdHeatmap: document.getElementById('jd-heatmap')               ,
    liveJobsList: document.getElementById('live-jobs-list')               ,
    customJdTitle: document.getElementById('custom-jd-title')                    ,
    customJdText: document.getElementById('custom-jd-text')                       ,
    analyzeJdBtn: document.getElementById('analyze-jd-btn')                     ,
    aiGenerateJdBtn: document.getElementById('ai-generate-jd-btn')                     ,
    jdMatchResults: document.getElementById('jd-match-results')               ,
    retroForm: document.getElementById('retro-form')                   ,
    retroCompany: document.getElementById('retro-company')                    ,
    retroRound: document.getElementById('retro-round')                    ,
    retroTags: document.getElementById('retro-tags')                    ,
    retroDifficulty: document.getElementById('retro-difficulty')                     ,
    retroRating: document.getElementById('retro-rating')                     ,
    retroQuestion: document.getElementById('retro-question')                       ,
    retroNotes: document.getElementById('retro-notes')                       ,
    retroSearch: document.getElementById('retro-search')                    ,
    retroList: document.getElementById('retro-list')               ,
    exportBackupBtn: document.getElementById('export-backup-btn')                     ,
    importBackupInput: document.getElementById('import-backup-input')                    ,
    openAiCoachBtn: document.getElementById('open-ai-coach-btn')                     ,
    closeAiDrawerBtn: document.getElementById('close-ai-drawer-btn')                     ,
    coachTabPractice: document.getElementById('coach-tab-practice')                     ,
    coachTabSettings: document.getElementById('coach-tab-settings')                     ,
    coachPanelPractice: document.getElementById('coach-panel-practice')               ,
    coachPanelSettings: document.getElementById('coach-panel-settings')               ,
    coachKeyBadge: document.getElementById('coach-key-badge')               ,
    openCloudSyncBtn: document.getElementById('open-cloud-sync-btn')                     ,
    closeCloudDrawerBtn: document.getElementById('close-cloud-drawer-btn')                     ,
    cloudSyncDrawer: document.getElementById('cloud-sync-drawer')               ,
    gistTokenInput: document.getElementById('gist-token-input')                    ,
    saveGistTokenBtn: document.getElementById('save-gist-token-btn')                     ,
    clearGistTokenBtn: document.getElementById('clear-gist-token-btn')                     ,
    gistSaveBtn: document.getElementById('gist-save-btn')                     ,
    gistLoadBtn: document.getElementById('gist-load-btn')                     ,
    cloudSyncStatus: document.getElementById('cloud-sync-status')               ,
    drawerOverlay: document.getElementById('drawer-overlay')               ,
    aiDrawer: document.getElementById('ai-coach-drawer')               ,
    aiProviderSelect: document.getElementById('ai-provider-select')                     ,
    aiKeyLabel: document.getElementById('ai-key-label')               ,
    openaiCustomFields: document.getElementById('openai-custom-fields')               ,
    openaiEndpointInput: document.getElementById('openai-endpoint-input')                    ,
    openaiModelInput: document.getElementById('openai-model-input')                    ,
    geminiKeyInput: document.getElementById('gemini-key-input')                    ,
    saveGeminiKeyBtn: document.getElementById('save-gemini-key-btn')                     ,
    clearGeminiKeyBtn: document.getElementById('clear-gemini-key-btn')                     ,
    coachQuestionInput: document.getElementById('coach-question-input')                       ,
    coachRubricInput: document.getElementById('coach-rubric-input')                    ,
    coachAnswerInput: document.getElementById('coach-answer-input')                       ,
    submitCoachBtn: document.getElementById('submit-coach-btn')                     ,
    coachOutput: document.getElementById('coach-output')               ,
    toast: document.getElementById('toast')               
  };

  function showToast(msg        )       {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    setTimeout(() => {
      el.toast.hidden = true;
    }, 3200);
  }

  function activeProfile()                       {
    return profiles.find((p) => p.id === activeProfileId) || profiles[0];
  }

  function activeBank()                 {
    const curated = bootstrap.banks[activeProfileId] || [];
    const custom = store.getCustomQuestions(activeProfileId);
    return [...custom, ...curated];
  }

  function activeJobs()                  {
    return jobsByProfile[activeProfileId] || [];
  }

  const SUN_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>';
  const MOON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';

  function applyTheme(theme        )       {
    document.documentElement.setAttribute('data-theme', theme);
    el.themeToggle.innerHTML = theme === 'light' ? MOON_SVG : SUN_SVG;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage failures
    }
  }

  function renderProfileControls()       {
    el.profileSelect.innerHTML = profiles
      .map((p) => {
        const hasBank = (bootstrap.banks[p.id]?.length || 0) + store.getCustomQuestions(p.id).length > 0;
        const suffix = hasBank ? '' : ' (Coming Soon)';
        return `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${suffix}</option>`;
      })
      .join('');
    el.profileSelect.value = activeProfileId;

    const p = activeProfile();
    const minY = p.experience?.minYears ?? 2;
    const maxY = p.experience?.maxYears ?? 8;
    el.profileBandBadge.textContent = `${minY}–${maxY} Years • Job Radar Synced`;
    el.heroTitle.textContent = `${p.name.replace(/\s*Job Radar$/i, '')} Interview Prep`;

    el.filterTag.innerHTML =
      '<option value="all">All Skill Tags</option>' +
      (p.skillTags || [])
        .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
        .join('');
  }

  function renderKpisAndMeters()       {
    const bank = activeBank();
    const mastery = store.getMasteryMap();
    const stats = computeReadinessStats(bank, mastery);
    const jobs = activeJobs();

    el.kpiReadiness.textContent = `${stats.readinessPercent}%`;
    el.kpiMastered.textContent = `${stats.mastered} / ${stats.total}`;
    el.kpiNeedsWork.textContent = String(stats.needsWork);
    el.kpiJobsCount.textContent = String(jobs.length);

    const p = activeProfile();
    if (bank.length === 0) {
      el.readinessBars.innerHTML = '';
      return;
    }

    const activeTag = el.filterTag.value;
    const allChip = `<button class="tag-chip ${activeTag === 'all' ? 'active' : ''}" data-filter-tag="all" type="button">All Tags <span class="tag-chip-pct">${stats.readinessPercent}%</span></button>`;
    const tagChips = (p.skillTags || [])
      .map((tag) => {
        const st = stats.byTag[tag];
        const pct = st ? st.readinessPercent : 0;
        return `<button class="tag-chip ${activeTag === tag ? 'active' : ''}" data-filter-tag="${escapeHtml(tag)}" type="button">${escapeHtml(tag)} <span class="tag-chip-pct">${pct}%</span></button>`;
      })
      .join('');
    el.readinessBars.innerHTML = allChip + tagChips;
  }

  function renderMasteryPillsHtml(qid        , status               )         {
    return (['needs-work', 'confident', 'mastered']         )
      .map(
        (st) => `
          <button class="mastery-btn ${status === st ? 'active' : ''}" data-qid="${escapeHtml(qid)}" data-status="${st}" type="button">
            ${st === 'needs-work' ? 'Needs Work' : st === 'confident' ? 'Confident' : 'Mastered'}
          </button>`
      )
      .join('');
  }

  function getFilteredArenaItems()                 {
    const bank = activeBank();
    if (bank.length === 0) return [];
    const mastery = store.getMasteryMap();
    const filters                        = {
      tag: el.filterTag.value,
      difficulty: el.filterDifficulty.value                                       ,
      format: el.filterFormat.value                                   ,
      mastery: el.filterMastery.value                                    ,
      query: el.searchInput.value
    };
    const filtered = filterQuestions(bank, filters, mastery);
    return weakSpotMode ? getWeakSpotQuestions(filtered, mastery) : filtered;
  }

  function renderPagination(totalPages        , page        )       {
    if (totalPages <= 1) {
      el.paginationBar.innerHTML = '';
      el.paginationBar.hidden = true;
      return;
    }

    el.paginationBar.hidden = false;
    const pageButtons           = [];
    pageButtons.push(
      `<button class="page-btn" data-page="${page - 1}" type="button" ${page <= 1 ? 'disabled' : ''}>&larr; Prev</button>`
    );

    for (let p = 1; p <= totalPages; p += 1) {
      pageButtons.push(
        `<button class="page-btn ${p === page ? 'active' : ''}" data-page="${p}" type="button" ${
          p === page ? 'aria-current="page"' : ''
        }>${p}</button>`
      );
    }

    pageButtons.push(
      `<button class="page-btn" data-page="${page + 1}" type="button" ${page >= totalPages ? 'disabled' : ''}>Next &rarr;</button>`
    );
    el.paginationBar.innerHTML = pageButtons.join('');
  }

  function switchStudyTab(tab                                            )       {
    activeStudyTab = tab;
    const tabs                                                                                      = [
      ['answer', el.studyTabAnswer, el.studyPanelAnswer],
      ['followups', el.studyTabFollowups, el.studyPanelFollowups],
      ['links', el.studyTabLinks, el.studyPanelLinks],
      ['coach', el.studyTabCoach, el.studyPanelCoach]
    ];
    for (const [key, btn, panel] of tabs) {
      const isActive = key === tab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      panel.classList.toggle('active', isActive);
      panel.hidden = !isActive;
    }
    if (tab === 'coach') updateCoachKeyBadge();
  }

  function renderStudyDrawer()       {
    if (!activeStudyId || el.studyDrawer.hidden) return;
    const bank = activeBank();
    const q = bank.find((item) => item.id === activeStudyId);
    if (!q) {
      closeAllDrawers();
      return;
    }

    const mastery = store.getMasteryMap();
    const status                = mastery[q.id] || 'unseen';
    const items = getFilteredArenaItems();
    const idx = items.findIndex((item) => item.id === q.id);
    const prevItem = idx > 0 ? items[idx - 1] : null;
    const nextItem = idx >= 0 && idx < items.length - 1 ? items[idx + 1] : null;

    el.studyPrevBtn.disabled = !prevItem;
    el.studyPrevBtn.dataset.qid = prevItem?.id || '';
    el.studyNextBtn.disabled = !nextItem;
    el.studyNextBtn.dataset.qid = nextItem?.id || '';

    const diffLabel = q.difficulty === 'senior' ? 'Senior 5–8y' : 'Mid 3–5y';
    el.studyBadges.innerHTML = `
      ${(q.tags || []).map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}
      <span class="meta-pill">${escapeHtml(diffLabel)}</span>
      <span class="meta-pill">${escapeHtml(q.format)}</span>
      ${q.frequency === 'high' ? '<span class="meta-pill high">Most Asked</span>' : ''}
      ${q.isCustom ? `<span class="meta-pill free">${escapeHtml(q.sourceLabel || 'Custom')}</span>` : ''}`;
    el.studyTitle.textContent = q.title;
    el.studyQuestionText.textContent = q.question;
    el.studyMasteryPills.innerHTML = renderMasteryPillsHtml(q.id, status);

    const points = formatAnswerPoints(q.seniorAnswer || '');
    el.studyPanelAnswer.innerHTML = `
      <div class="answer-box">
        <strong>Senior 3–8 Yr Answer</strong>
        <ul class="answer-bullets">
          ${points.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('')}
        </ul>
      </div>
      ${q.codeSnippet ? `<pre class="code-block"><code>${escapeHtml(q.codeSnippet)}</code></pre>` : ''}
      <div class="trap-box">
        <strong>Junior Trap / Red Flag</strong>
        <p style="margin:8px 0 0;">${escapeHtml(q.juniorTrap || '')}</p>
      </div>`;

    const followUps = q.followUps || [];
    el.studyTabFollowups.textContent = `Follow-Ups (${followUps.length})`;
    updateCoachKeyBadge();
    const shownFollowUps = followUpProgress.get(q.id) || 0;
    el.studyPanelFollowups.innerHTML =
      followUps.length > 0
        ? `<div class="followup-box">
            <strong>Follow-Up Trap Chain (${Math.min(shownFollowUps, followUps.length)}/${followUps.length})</strong>
            ${followUps
              .slice(0, shownFollowUps)
              .map(
                (f, fIdx) => `
                  <div style="margin-top:10px;">
                    <div><strong>L${fIdx + 1}:</strong> ${escapeHtml(f.prompt)}</div>
                    <div class="muted-text" style="margin-top:4px;">${escapeHtml(f.answer)}</div>
                  </div>`
              )
              .join('')}
            ${
              shownFollowUps < followUps.length
                ? `<button class="accent-btn next-followup-btn" data-qid="${escapeHtml(q.id)}" type="button" style="margin-top:10px;">Reveal Follow-Up L${shownFollowUps + 1}</button>`
                : '<p class="muted-text" style="margin:10px 0 0;">All follow-up steps revealed.</p>'
            }
          </div>`
        : '<div class="panel-card"><p class="muted-text" style="margin:0;">No follow-up chain defined for this question.</p></div>';

    const bookmarks = store.getBookmarks(q.id);
    const verifiedLinks = q.resources.filter((r) => r.isFree && isSafeHttpUrl(r.url));
    el.studyPanelLinks.innerHTML = `
      <div class="resources-box" style="margin-top:0;">
        <div class="section-header" style="margin-bottom:8px;">
          <strong>Verified Free Study Links</strong>
          ${
            !showBookmarkForm
              ? `<button class="ghost-btn toggle-bm-form-btn" type="button">+ Add My Link</button>`
              : ''
          }
        </div>
        ${
          verifiedLinks.length > 0
            ? verifiedLinks
                .map(
                  (r) => `
                    <div class="resource-item">
                      <div>
                        <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title)}</a>
                        <div class="muted-text">${escapeHtml(r.creator)} &bull; ${escapeHtml(r.type.toUpperCase())}${r.note ? ` — ${escapeHtml(r.note)}` : ''}</div>
                      </div>
                      <span class="meta-pill free">Free</span>
                    </div>`
                )
                .join('')
            : '<p class="muted-text">No preset resources for this question yet.</p>'
        }
        ${bookmarks
          .map(
            (b) => `
              <div class="resource-item">
                <div>
                  <a href="${escapeHtml(b.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.title)}</a>
                  <div class="muted-text">Personal Link${b.note ? ` — ${escapeHtml(b.note)}` : ''}</div>
                </div>
                <button class="ghost-btn remove-bm-btn" data-bmid="${escapeHtml(b.id)}" type="button">Remove</button>
              </div>`
          )
          .join('')}
        ${
          showBookmarkForm
            ? `<form class="bm-form row-actions" data-qid="${escapeHtml(q.id)}" style="margin-top:10px;">
                <input class="text-input bm-title" type="text" placeholder="My link title" style="flex:1;min-width:130px;">
                <input class="text-input bm-url" type="url" placeholder="https://youtube.com/..." style="flex:1.4;min-width:170px;">
                <input class="text-input bm-note" type="text" placeholder="Short note" style="flex:1;min-width:120px;">
                <button class="accent-btn" type="submit">Save Link</button>
                <button class="ghost-btn cancel-bm-form-btn" type="button">Cancel</button>
              </form>`
            : ''
        }
      </div>`;
  }

  function openStudyDrawer(qid        , initialTab                                             = 'answer')       {
    const switchedQuestion = activeStudyId !== qid;
    closeAllDrawers();
    activeStudyId = qid;
    showBookmarkForm = false;
    if (switchedQuestion) {
      el.studyCoachAnswerInput.value = '';
      el.studyCoachOutput.hidden = true;
      el.studyCoachOutput.innerHTML = '';
    }
    revealOverlayTarget(el.studyDrawer);
    switchStudyTab(initialTab);
    renderStudyDrawer();
  }

  function renderArena()       {
    const bank = activeBank();
    el.readinessBars.querySelectorAll             ('[data-filter-tag]').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.filterTag === el.filterTag.value);
    });

    if (bank.length === 0) {
      const p = activeProfile();
      el.arenaMeta.textContent = 'Question bank roadmap';
      el.paginationBar.innerHTML = '';
      el.paginationBar.hidden = true;
      el.questionsContainer.innerHTML = `
        <div class="panel-card">
          <h3>${escapeHtml(p.name)} — Question Bank Coming Soon</h3>
          <p class="muted-text">Synced skill tags: ${(p.skillTags || []).map(escapeHtml).join(', ')}</p>
          <p class="muted-text" style="margin-top:8px;">You can still explore live job demand and paste JDs in the <strong>Live JD Prep Matcher</strong> tab, or log rounds in <strong>Interview Retro Vault</strong>.</p>
        </div>`;
      return;
    }

    const mastery = store.getMasteryMap();
    const items = getFilteredArenaItems();

    if (items.length === 0) {
      el.arenaMeta.textContent = `Showing 0 of ${bank.length} questions`;
      el.paginationBar.innerHTML = '';
      el.paginationBar.hidden = true;
      el.questionsContainer.innerHTML = `
        <div class="panel-card">
          <p class="muted-text">No questions match those filters.</p>
          <button id="empty-reset-btn" class="accent-btn" type="button" style="margin-top:10px;">Reset Filters</button>
        </div>`;
      return;
    }

    const paged = paginateItems(items, currentPage, pageSize);
    currentPage = paged.page;

    el.arenaMeta.textContent = weakSpotMode
      ? `Weak-Spot Drill Mode: showing ${paged.startIndex}–${paged.endIndex} of ${paged.totalItems} priority questions (Page ${paged.page} of ${paged.totalPages})`
      : `Showing ${paged.startIndex}–${paged.endIndex} of ${paged.totalItems} questions (Page ${paged.page} of ${paged.totalPages})`;

    el.questionsContainer.innerHTML = paged.items
      .map((q) => {
        const status                = mastery[q.id] || 'unseen';
        const primaryTag = q.tags[0] || 'General';
        const diffLabel = q.difficulty === 'senior' ? 'Senior 5–8y' : 'Mid 3–5y';
        const metaParts = [diffLabel, q.format];
        if (q.frequency === 'high') metaParts.push('Most Asked');

        return `
          <article class="question-card" data-qid="${escapeHtml(q.id)}">
            <div class="card-head">
              <div>
                <div class="badge-row">
                  <span class="tag-pill">${escapeHtml(primaryTag)}</span>
                  <span class="quiet-meta">${escapeHtml(metaParts.join(' · '))}</span>
                  ${q.isCustom ? `<span class="meta-pill free">${escapeHtml(q.sourceLabel || 'Custom')}</span>` : ''}
                </div>
                <h3 class="question-title">${escapeHtml(q.title)}</h3>
              </div>
              <div class="mastery-pills">
                ${renderMasteryPillsHtml(q.id, status)}
              </div>
            </div>

            <p class="question-prompt">${escapeHtml(q.question)}</p>

            <div class="row-actions">
              <button class="primary-pill-btn open-study-btn" data-qid="${escapeHtml(q.id)}" type="button">
                Study &rarr;
              </button>
              ${
                q.isCustom
                  ? `<button class="ghost-btn delete-custom-btn" data-qid="${escapeHtml(q.id)}" type="button">Delete Custom</button>`
                  : ''
              }
            </div>
          </article>`;
      })
      .join('');

    renderPagination(paged.totalPages, paged.page);
    renderStudyDrawer();
  }

  function renderJdMatcher()       {
    const p = activeProfile();
    const jobs = activeJobs();
    const heatmap = computeTagDemandHeatmap(jobs, p.skillTags || []);

    el.jdHeatmap.innerHTML =
      heatmap.length === 0
        ? '<p class="muted-text">No synced jobs for this profile yet.</p>'
        : heatmap
            .map(
              (item) => `
              <div class="heatmap-row">
                <div class="heatmap-label">
                  <span>${escapeHtml(item.tag)}</span>
                  <span>${item.count} jobs (${item.percent}%)</span>
                </div>
                <div class="meter-track"><div class="meter-fill" style="width:${item.percent}%"></div></div>
              </div>`
            )
            .join('');

    el.liveJobsList.innerHTML =
      jobs.length === 0
        ? '<p class="muted-text">No active roles in snapshot.</p>'
        : jobs
            .slice(0, 20)
            .map(
              (j) => `
              <div class="job-mini-card">
                <strong>${escapeHtml(j.title)}</strong>
                <div class="muted-text">${escapeHtml(j.company)} • ${escapeHtml(j.location)}</div>
                <div class="badge-row" style="margin-top:6px;">
                  ${(j.tags || []).map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}
                </div>
                <div class="row-actions" style="margin-top:8px;">
                  <button class="accent-btn prep-job-btn" data-jobid="${escapeHtml(j.id)}" type="button">Prep for This Job</button>
                  ${
                    isSafeHttpUrl(j.url)
                      ? `<a class="ghost-btn" style="text-decoration:none;" href="${escapeHtml(j.url)}" target="_blank" rel="noopener noreferrer">Open JD</a>`
                      : ''
                  }
                </div>
              </div>`
            )
            .join('');
  }

  function runJdAnalysis(title        , description        , existingTags           = [])       {
    const p = activeProfile();
    const result = matchJobToQuestions(
      { title, description, existingTags },
      activeBank(),
      p.skillTags || []
    );

    el.jdMatchResults.innerHTML = `
      <h3>Matched Prep Checklist${title ? `: ${escapeHtml(title)}` : ''}</h3>
      <div class="badge-row">
        ${
          result.detectedTags.length > 0
            ? result.detectedTags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')
            : '<span class="muted-text">No matching profile skill tags detected in text.</span>'
        }
      </div>
      ${
        result.uncoveredTags.length > 0
          ? `<p class="muted-text" style="color:var(--warn);margin-bottom:10px;">Uncovered tags in current question bank: ${result.uncoveredTags.map(escapeHtml).join(', ')}</p>`
          : ''
      }
      <div class="cards-stack">
        ${
          result.matchedQuestions.length === 0
            ? '<p class="muted-text">No curated questions matched yet for this profile.</p>'
            : result.matchedQuestions
                .map(
                  (m) => `
                  <div class="job-mini-card">
                    <div class="badge-row">${m.matchedTags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}</div>
                    <strong>${escapeHtml(m.question.title)}</strong>
                    <p class="muted-text" style="margin-top:4px;">${escapeHtml(m.question.question)}</p>
                  </div>`
                )
                .join('')
        }
      </div>`;
  }

  function renderRetros()       {
    const query = (el.retroSearch.value || '').trim().toLowerCase();
    const retros = store.getRetros().filter((r) => {
      if (!query) return true;
      return `${r.company} ${r.round} ${r.question} ${r.notes} ${r.tags.join(' ')}`
        .toLowerCase()
        .includes(query);
    });

    el.retroList.innerHTML =
      retros.length === 0
        ? '<p class="muted-text">No logged interviews yet. Log your first real round on the left.</p>'
        : retros
            .map(
              (r) => `
              <div class="job-mini-card">
                <div class="card-head">
                  <div>
                    <strong>${escapeHtml(r.company)}</strong> • <span class="muted-text">${escapeHtml(r.round)} • Score ${r.rating}/5</span>
                    <div class="badge-row" style="margin-top:6px;">
                      ${r.tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}
                    </div>
                  </div>
                  <div class="row-actions">
                    <button class="accent-btn promote-retro-btn" data-retroid="${escapeHtml(r.id)}" type="button">Add to Study Bank</button>
                    <button class="ghost-btn delete-retro-btn" data-retroid="${escapeHtml(r.id)}" type="button">Delete</button>
                  </div>
                </div>
                <p style="margin:6px 0;">${escapeHtml(r.question)}</p>
                ${r.notes ? `<p class="muted-text">${escapeHtml(r.notes)}</p>` : ''}
              </div>`
            )
            .join('');
  }

  let lockedScrollY = 0;

  function setPageScrollLocked(locked         )       {
    const currentlyLocked = document.body.classList.contains('modal-open');
    if (locked === currentlyLocked) return;
    if (locked) {
      lockedScrollY = window.scrollY;
      document.documentElement.classList.add('modal-open');
      document.body.classList.add('modal-open');
      document.body.style.top = `-${lockedScrollY}px`;
    } else {
      document.documentElement.classList.remove('modal-open');
      document.body.classList.remove('modal-open');
      document.body.style.top = '';
      window.scrollTo(0, lockedScrollY);
    }
  }

  function revealOverlayTarget(targetEl             )       {
    el.drawerOverlay.hidden = false;
    targetEl.hidden = false;
    setPageScrollLocked(true);
  }

  function closeAllDrawers()       {
    el.drawerOverlay.hidden = true;
    el.aiDrawer.hidden = true;
    el.cloudSyncDrawer.hidden = true;
    el.studyDrawer.hidden = true;
    setPageScrollLocked(false);
  }

  function getActiveAiParams() {
    const cfg = store.getAiConfig();
    const provider = cfg.provider;
    const apiKey =
      provider === 'groq'
        ? cfg.groqKey || ''
        : provider === 'openai'
          ? cfg.openaiKey || ''
          : cfg.geminiKey || '';
    return {
      provider,
      apiKey,
      customEndpoint: cfg.openaiEndpoint,
      customModel: cfg.openaiModel
    };
  }

  function syncSettingsFieldsFromConfig(overrideProvider             )       {
    const cfg = store.getAiConfig();
    const p = overrideProvider || cfg.provider;
    el.aiProviderSelect.value = p;
    el.openaiCustomFields.hidden = p !== 'openai';
    if (p === 'groq') {
      el.aiKeyLabel.textContent = 'Groq API Key (console.groq.com)';
      el.geminiKeyInput.placeholder = 'gsk_...';
      el.geminiKeyInput.value = cfg.groqKey || '';
    } else if (p === 'openai') {
      el.aiKeyLabel.textContent = 'OpenAI / OpenRouter API Key';
      el.geminiKeyInput.placeholder = 'sk-...';
      el.geminiKeyInput.value = cfg.openaiKey || '';
      el.openaiEndpointInput.value = cfg.openaiEndpoint || 'https://api.openai.com/v1/chat/completions';
      el.openaiModelInput.value = cfg.openaiModel || 'gpt-4o-mini';
    } else {
      el.aiKeyLabel.textContent = 'Gemini API Key (Google AI Studio)';
      el.geminiKeyInput.placeholder = 'AIza...';
      el.geminiKeyInput.value = cfg.geminiKey || '';
    }
  }

  function updateCoachKeyBadge()       {
    const { provider, apiKey } = getActiveAiParams();
    const label = provider === 'groq' ? 'Groq' : provider === 'openai' ? 'OpenAI' : 'Gemini';
    const text = apiKey ? `${label} Ready` : `${label}: No Key`;
    const cls = `sync-badge ${apiKey ? 'live' : 'snapshot'}`;
    if (el.coachKeyBadge) {
      el.coachKeyBadge.textContent = text;
      el.coachKeyBadge.className = cls;
    }
    if (el.studyCoachKeyBadge) {
      el.studyCoachKeyBadge.textContent = text;
      el.studyCoachKeyBadge.className = cls;
    }
  }

  function switchCoachTab(tab                         )       {
    el.coachTabPractice.classList.toggle('active', tab === 'practice');
    el.coachTabSettings.classList.toggle('active', tab === 'settings');
    el.coachPanelPractice.classList.toggle('active', tab === 'practice');
    el.coachPanelSettings.classList.toggle('active', tab === 'settings');
  }

  function openAiDrawer(questionText = '', rubricText = '', forceTab                          )       {
    closeAllDrawers();
    if (questionText) {
      el.coachQuestionInput.value = questionText;
      el.coachAnswerInput.value = '';
      el.coachOutput.hidden = true;
      el.coachOutput.innerHTML = '';
    }
    if (rubricText) el.coachRubricInput.value = rubricText;
    syncSettingsFieldsFromConfig();
    updateCoachKeyBadge();
    const hasKey = Boolean(getActiveAiParams().apiKey);
    const initialTab = forceTab || (questionText || hasKey ? 'practice' : 'settings');
    switchCoachTab(initialTab);
    revealOverlayTarget(el.aiDrawer);
  }

  function openCloudDrawer()       {
    closeAllDrawers();
    el.gistTokenInput.value = store.getGistToken();
    revealOverlayTarget(el.cloudSyncDrawer);
  }

  function switchTab(tabId        )       {
    activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-tab') === activeTab);
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${activeTab}`);
    });
  }

  function renderAll()       {
    renderProfileControls();
    renderKpisAndMeters();
    renderArena();
    renderJdMatcher();
    renderRetros();
  }

  async function syncRemote()                {
    el.syncBadge.textContent = 'Syncing...';
    el.syncBadge.className = 'sync-badge snapshot';
    try {
      const result = await loadBridgeData({
        baseUrl: bootstrap.jobBotBaseUrl,
        fallbackProfiles: bootstrap.fallbackProfiles,
        fallbackJobs: bootstrap.fallbackJobs,
        timeoutMs: 2500
      });
      profiles = result.profiles;
      jobsByProfile = result.jobsByProfile;
      el.syncBadge.textContent = result.syncStatus === 'live' ? 'Live Synced' : 'Offline Snapshot';
      el.syncBadge.className = `sync-badge ${result.syncStatus}`;
      renderAll();
    } catch {
      el.syncBadge.textContent = 'Offline Snapshot';
      el.syncBadge.className = 'sync-badge snapshot';
    }
  }

  try {
    const savedTheme = window.localStorage.getItem(THEME_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', savedTheme);
      el.themeToggle.innerHTML = savedTheme === 'light' ? MOON_SVG : SUN_SVG;
    }
  } catch {
    // Ignore storage error
  }

  el.themeToggle.addEventListener('click', () => {
    const curr = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyTheme(curr);
  });

  el.retrySyncBtn.addEventListener('click', () => {
    void syncRemote();
  });

  el.profileSelect.addEventListener('change', () => {
    activeProfileId = el.profileSelect.value;
    weakSpotMode = false;
    currentPage = 1;
    closeAllDrawers();
    renderAll();
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-tab');
      if (next) switchTab(next);
    });
  });

  [el.filterTag, el.filterDifficulty, el.filterFormat, el.filterMastery].forEach((sel) => {
    sel.addEventListener('change', () => {
      weakSpotMode = false;
      currentPage = 1;
      renderArena();
    });
  });

  el.searchInput.addEventListener('input', () => {
    currentPage = 1;
    renderArena();
  });

  el.pageSizeSelect.addEventListener('change', () => {
    pageSize = Number(el.pageSizeSelect.value) || 10;
    currentPage = 1;
    renderArena();
  });

  el.drillWeakBtn.addEventListener('click', () => {
    weakSpotMode = !weakSpotMode;
    currentPage = 1;
    el.drillWeakBtn.textContent = weakSpotMode ? 'Exit Weak-Spot Drill' : 'Drill Weak Spots';
    renderArena();
  });

  const resetFilters = ()       => {
    weakSpotMode = false;
    currentPage = 1;
    el.drillWeakBtn.textContent = 'Drill Weak Spots';
    el.searchInput.value = '';
    el.filterTag.value = 'all';
    el.filterDifficulty.value = 'all';
    el.filterFormat.value = 'all';
    el.filterMastery.value = 'all';
    renderArena();
  };

  el.resetFiltersBtn.addEventListener('click', resetFilters);

  el.readinessBars.addEventListener('click', (e) => {
    const target = (e.target               ).closest             ('[data-filter-tag]');
    if (!target) return;
    el.filterTag.value = target.dataset.filterTag || 'all';
    weakSpotMode = false;
    currentPage = 1;
    renderArena();
  });

  el.paginationBar.addEventListener('click', (e) => {
    const btn = (e.target               ).closest                   ('[data-page]');
    if (!btn || btn.disabled) return;
    const nextPage = Number(btn.dataset.page);
    if (!Number.isFinite(nextPage) || nextPage < 1) return;
    currentPage = nextPage;
    renderArena();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  function toggleQuestionMastery(qid        , st               )       {
    const current = store.getMasteryMap()[qid];
    store.setMastery(qid, current === st ? 'unseen' : st);
    renderKpisAndMeters();
    renderArena();
  }

  el.questionsContainer.addEventListener('click', (e) => {
    const node = e.target               ;
    if (node.id === 'empty-reset-btn') {
      resetFilters();
      return;
    }

    const masteryBtn = node.closest             ('.mastery-btn');
    if (masteryBtn) {
      toggleQuestionMastery(masteryBtn.dataset.qid , masteryBtn.dataset.status                 );
      return;
    }

    const studyBtn = node.closest             ('.open-study-btn');
    if (studyBtn) {
      openStudyDrawer(studyBtn.dataset.qid );
      return;
    }

    const delCustomBtn = node.closest             ('.delete-custom-btn');
    if (delCustomBtn) {
      store.deleteCustomQuestion(delCustomBtn.dataset.qid );
      showToast('Removed custom question.');
      renderKpisAndMeters();
      renderArena();
    }
  });

  el.closeStudyDrawerBtn.addEventListener('click', closeAllDrawers);

  el.studyPrevBtn.addEventListener('click', () => {
    const prevId = el.studyPrevBtn.dataset.qid;
    if (prevId) openStudyDrawer(prevId);
  });

  el.studyNextBtn.addEventListener('click', () => {
    const nextId = el.studyNextBtn.dataset.qid;
    if (nextId) openStudyDrawer(nextId);
  });

  el.studyTabAnswer.addEventListener('click', () => switchStudyTab('answer'));
  el.studyTabFollowups.addEventListener('click', () => switchStudyTab('followups'));
  el.studyTabLinks.addEventListener('click', () => switchStudyTab('links'));
  el.studyTabCoach.addEventListener('click', () => {
    switchStudyTab('coach');
    el.studyCoachAnswerInput.focus();
  });

  el.studyCoachOpenKeyBtn.addEventListener('click', () => {
    returnToStudyId = activeStudyId;
    openAiDrawer('', '', 'settings');
  });

  async function runAndRenderCoachEvaluation(
    question        ,
    seniorRubric        ,
    candidateAnswer        ,
    outputEl             
  )                {
    const ai = getActiveAiParams();
    outputEl.hidden = false;
    outputEl.innerHTML = '<p class="muted-text">Evaluating answer...</p>';
    const res = await evaluateAnswerWithAi({
      ...ai,
      question,
      seniorRubric: seniorRubric || 'Evaluate depth, architecture trade-offs, security, and edge cases.',
      candidateAnswer,
      onProgress: (msg) => {
        outputEl.innerHTML = `<p class="muted-text">${escapeHtml(msg)}</p>`;
      }
    });

    if (!res.ok || !res.evaluation) {
      outputEl.innerHTML = `<p style="color:var(--danger);margin:0;">${escapeHtml(res.error || 'Evaluation failed.')}</p>`;
      return;
    }

    const ev = res.evaluation;
    const modelNote = res.modelUsed ? `<span class="muted-text" style="font-size:0.78rem;"> (${escapeHtml(res.modelUsed)})</span>` : '';
    outputEl.innerHTML = `
      <strong>Score: ${ev.score}/10${modelNote}</strong>
      <div><strong>Strengths:</strong><ul>${ev.strengths.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul></div>
      <div><strong>Missing Senior Points:</strong><ul>${ev.missingPoints.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul></div>
      <div><strong>Next Follow-Up:</strong> <span class="muted-text">${escapeHtml(ev.followUpQuestion)}</span></div>`;
  }

  el.studyCoachSubmitBtn.addEventListener('click', async () => {
    const q = activeBank().find((item) => item.id === activeStudyId);
    if (!q) return;
    await runAndRenderCoachEvaluation(q.question, q.seniorAnswer, el.studyCoachAnswerInput.value, el.studyCoachOutput);
  });

  el.studyDrawer.addEventListener('click', (e) => {
    const node = e.target               ;

    const masteryBtn = node.closest             ('.mastery-btn');
    if (masteryBtn) {
      toggleQuestionMastery(masteryBtn.dataset.qid , masteryBtn.dataset.status                 );
      return;
    }

    const followBtn = node.closest             ('.next-followup-btn');
    if (followBtn) {
      const qid = followBtn.dataset.qid ;
      followUpProgress.set(qid, (followUpProgress.get(qid) || 0) + 1);
      renderStudyDrawer();
      return;
    }

    if (node.closest('.toggle-bm-form-btn')) {
      showBookmarkForm = true;
      renderStudyDrawer();
      return;
    }

    if (node.closest('.cancel-bm-form-btn')) {
      showBookmarkForm = false;
      renderStudyDrawer();
      return;
    }

    const removeBmBtn = node.closest             ('.remove-bm-btn');
    if (removeBmBtn) {
      store.removeBookmark(removeBmBtn.dataset.bmid );
      renderStudyDrawer();
    }
  });

  el.studyDrawer.addEventListener('submit', (e) => {
    const form = (e.target               ).closest                 ('.bm-form');
    if (!form) return;
    e.preventDefault();
    const qid = form.dataset.qid ;
    const title = (form.querySelector('.bm-title')                    ).value;
    const url = (form.querySelector('.bm-url')                    ).value;
    const note = (form.querySelector('.bm-note')                    ).value;
    const res = store.addBookmark(qid, { title, url, note });
    if (!res.ok) {
      showToast(res.error || 'Could not save link.');
      return;
    }
    showBookmarkForm = false;
    showToast('Saved personal study link.');
    renderStudyDrawer();
  });

  el.liveJobsList.addEventListener('click', (e) => {
    const btn = (e.target               ).closest             ('.prep-job-btn');
    if (!btn) return;
    const job = activeJobs().find((j) => j.id === btn.dataset.jobid);
    if (!job) return;
    selectedJobId = job.id;
    el.customJdTitle.value = `${job.title} @ ${job.company}`;
    el.customJdText.value = job.description || job.title;
    runJdAnalysis(job.title, job.description, job.tags);
  });

  el.analyzeJdBtn.addEventListener('click', () => {
    selectedJobId = '';
    runJdAnalysis(el.customJdTitle.value, el.customJdText.value);
  });

  function renderAiJdQuestions(questions                           , modelUsed         , fromCache = false)       {
    lastAiQuestions = questions;
    const badgeText = fromCache
      ? `Instant Cache${modelUsed ? ` (${escapeHtml(modelUsed)})` : ''}`
      : modelUsed
        ? `Generated via ${escapeHtml(modelUsed)}`
        : 'Generated';
    el.jdMatchResults.innerHTML = `
      <div class="vault-header">
        <h3>AI-Generated JD Practice Questions</h3>
        <button id="regen-ai-jd-btn" class="ghost-btn" type="button">Regenerate</button>
      </div>
      <p class="muted-text" style="margin-bottom:8px;"><strong>${badgeText}</strong></p>
      <div class="cards-stack">
        ${lastAiQuestions
          .map(
            (q, idx) => `
            <div class="job-mini-card">
              <span class="tag-pill">${escapeHtml(q.focusTag)}</span>
              <p style="margin:6px 0;"><strong>${escapeHtml(q.question)}</strong></p>
              <p class="muted-text">Tests: ${escapeHtml(q.whatInterviewerTests)}</p>
              ${q.seniorAnswer ? `<p class="muted-text" style="margin-top:6px;"><strong>Senior Angle:</strong> ${escapeHtml(q.seniorAnswer)}</p>` : ''}
              <div class="row-actions" style="margin-top:8px;">
                <button class="accent-btn promote-ai-btn" data-ai-idx="${idx}" type="button">Add to Study Bank</button>
              </div>
            </div>`
          )
          .join('')}
      </div>`;
  }

  async function triggerAiJdGeneration(forceRefresh = false)                {
    const ai = getActiveAiParams();
    if (!ai.apiKey) {
      openAiDrawer();
      switchCoachTab('settings');
      showToast('Save an AI API key first (Groq or Gemini).');
      return;
    }

    const title = el.customJdTitle.value || activeProfile().name;
    const desc = el.customJdText.value;
    const cacheKey = selectedJobId || `custom:${title.trim()}::${desc.trim().slice(0, 180)}`;

    if (!forceRefresh) {
      const cached = store.getCachedJdQuestions(cacheKey);
      if (cached && cached.questions.length > 0) {
        renderAiJdQuestions(cached.questions, cached.modelUsed, true);
        return;
      }
    }

    el.jdMatchResults.innerHTML = `<p class="muted-text">Generating tailored interview questions...</p>`;
    const res = await generateQuestionsWithAi({
      ...ai,
      jobTitle: title,
      jobDescription: desc,
      onProgress: (msg) => {
        el.jdMatchResults.innerHTML = `<p class="muted-text">${escapeHtml(msg)}</p>`;
      }
    });
    if (!res.ok) {
      el.jdMatchResults.innerHTML = `<p class="muted-text" style="color:var(--danger);">${escapeHtml(res.error || 'Failed')}</p>`;
      return;
    }
    const questions = res.questions || [];
    store.setCachedJdQuestions(cacheKey, { modelUsed: res.modelUsed, questions });
    renderAiJdQuestions(questions, res.modelUsed, false);
  }

  el.aiGenerateJdBtn.addEventListener('click', () => {
    void triggerAiJdGeneration(false);
  });

  el.jdMatchResults.addEventListener('click', (e) => {
    const regenBtn = (e.target               ).closest             ('#regen-ai-jd-btn');
    if (regenBtn) {
      void triggerAiJdGeneration(true);
      return;
    }
    const btn = (e.target               ).closest             ('.promote-ai-btn');
    if (!btn) return;
    const item = lastAiQuestions[Number(btn.dataset.aiIdx)];
    if (!item) return;
    const res = store.addCustomQuestion({
      profileId: activeProfileId,
      title: item.question.slice(0, 72),
      tags: item.focusTag ? [item.focusTag] : [activeProfile().defaultTag || '[Power Apps Developer]'],
      difficulty: 'senior',
      format: 'concept',
      question: item.question,
      seniorAnswer: item.seniorAnswer || item.whatInterviewerTests,
      juniorTrap: item.juniorTrap,
      sourceLabel: 'AI Generated'
    });
    if (!res.ok) {
      showToast(res.error || 'Could not add question.');
      return;
    }
    btn.textContent = 'Added to Study Bank ✓';
    btn.setAttribute('disabled', 'true');
    showToast('Added AI question to Topic & Drill Arena.');
    renderKpisAndMeters();
    renderArena();
  });

  el.retroForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const rawTags = el.retroTags.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = store.addRetro({
      company: el.retroCompany.value,
      round: el.retroRound.value,
      tags: rawTags,
      difficulty: el.retroDifficulty.value                    ,
      rating: Number(el.retroRating.value),
      question: el.retroQuestion.value,
      notes: el.retroNotes.value
    });
    if (!res.ok) {
      showToast(res.error || 'Invalid retro entry.');
      return;
    }
    el.retroForm.reset();
    showToast('Interview retro saved.');
    renderRetros();
  });

  el.retroSearch.addEventListener('input', () => renderRetros());

  el.retroList.addEventListener('click', (e) => {
    const target = e.target               ;
    const promoteBtn = target.closest             ('.promote-retro-btn');
    if (promoteBtn) {
      const retro = store.getRetros().find((r) => r.id === promoteBtn.dataset.retroid);
      if (!retro) return;
      const res = store.addCustomQuestion({
        profileId: activeProfileId,
        title: `${retro.company} (${retro.round})`,
        tags: retro.tags.length > 0 ? retro.tags : [activeProfile().defaultTag || '[Power Apps Developer]'],
        difficulty: retro.difficulty,
        format: 'concept',
        question: retro.question,
        seniorAnswer: retro.notes || 'Review your notes or practice this round question with AI Coach.',
        sourceLabel: 'From Retro'
      });
      if (!res.ok) {
        showToast(res.error || 'Could not add to Study Bank.');
        return;
      }
      showToast('Added Retro question to Topic & Drill Arena!');
      renderKpisAndMeters();
      renderArena();
      return;
    }

    const btn = target.closest             ('.delete-retro-btn');
    if (!btn) return;
    store.deleteRetro(btn.dataset.retroid );
    renderRetros();
  });

  el.exportBackupBtn.addEventListener('click', () => {
    const blob = new Blob([store.exportBackupJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'interview-prep-hub-backup.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  el.importBackupInput.addEventListener('change', async () => {
    const file = el.importBackupInput.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = store.importBackupJson(text);
    el.importBackupInput.value = '';
    if (!res.ok) {
      showToast(res.error || 'Import failed.');
      return;
    }
    showToast(`Imported ${res.importedRetros ?? 0} retro entries.`);
    renderAll();
  });

  el.openAiCoachBtn.addEventListener('click', () => {
    returnToStudyId = '';
    openAiDrawer();
  });
  el.closeAiDrawerBtn.addEventListener('click', () => {
    if (returnToStudyId) {
      const studyId = returnToStudyId;
      returnToStudyId = '';
      openStudyDrawer(studyId, 'coach');
      return;
    }
    closeAllDrawers();
  });
  el.openCloudSyncBtn.addEventListener('click', () => {
    returnToStudyId = '';
    openCloudDrawer();
  });
  el.closeCloudDrawerBtn.addEventListener('click', closeAllDrawers);
  el.drawerOverlay.addEventListener('click', () => {
    returnToStudyId = '';
    closeAllDrawers();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (!el.aiDrawer.hidden || !el.cloudSyncDrawer.hidden || !el.studyDrawer.hidden)) {
      returnToStudyId = '';
      closeAllDrawers();
    }
  });

  el.saveGistTokenBtn.addEventListener('click', () => {
    store.setGistToken(el.gistTokenInput.value);
    el.cloudSyncStatus.textContent = 'GitHub token saved locally in this browser.';
    showToast('GitHub Gist token saved.');
  });

  el.clearGistTokenBtn.addEventListener('click', () => {
    store.setGistToken('');
    store.setGistId('');
    el.gistTokenInput.value = '';
    el.cloudSyncStatus.textContent = 'GitHub token cleared.';
    showToast('GitHub Gist token cleared.');
  });

  el.gistSaveBtn.addEventListener('click', async () => {
    const token = (el.gistTokenInput.value || store.getGistToken()).trim();
    if (token) store.setGistToken(token);
    el.cloudSyncStatus.innerHTML = '<span class="muted-text">Saving backup to your private GitHub Gist...</span>';
    const res = await saveBackupToGist({
      token,
      backupJson: store.exportBackupJson(),
      cachedGistId: store.getGistId()
    });
    if (!res.ok) {
      el.cloudSyncStatus.innerHTML = `<span style="color:var(--danger);">${escapeHtml(res.error || 'Cloud save failed.')}</span>`;
      return;
    }
    if (res.gistId) store.setGistId(res.gistId);
    el.cloudSyncStatus.innerHTML = `<span style="color:var(--good);">${res.created ? 'Created private Gist backup' : 'Updated private Gist backup'} successfully!</span>`;
    showToast('Saved progress to your GitHub Gist.');
  });

  el.gistLoadBtn.addEventListener('click', async () => {
    const token = (el.gistTokenInput.value || store.getGistToken()).trim();
    if (token) store.setGistToken(token);
    el.cloudSyncStatus.innerHTML = '<span class="muted-text">Looking up your private GitHub Gist backup...</span>';
    const res = await loadBackupFromGist({ token });
    if (!res.ok || !res.backupJson) {
      el.cloudSyncStatus.innerHTML = `<span style="color:var(--danger);">${escapeHtml(res.error || 'Cloud load failed.')}</span>`;
      return;
    }
    const imported = store.importBackupJson(res.backupJson);
    if (!imported.ok) {
      el.cloudSyncStatus.innerHTML = `<span style="color:var(--danger);">${escapeHtml(imported.error || 'Invalid cloud backup.')}</span>`;
      return;
    }
    if (res.gistId) store.setGistId(res.gistId);
    el.cloudSyncStatus.innerHTML = `<span style="color:var(--good);">Loaded backup (${imported.importedRetros ?? 0} retros) from GitHub Gist!</span>`;
    showToast('Loaded progress from your GitHub Gist.');
    renderAll();
  });

  el.coachTabPractice.addEventListener('click', () => switchCoachTab('practice'));
  el.coachTabSettings.addEventListener('click', () => switchCoachTab('settings'));

  el.aiProviderSelect.addEventListener('change', () => {
    const nextProvider = el.aiProviderSelect.value              ;
    store.setAiConfig({ provider: nextProvider });
    syncSettingsFieldsFromConfig(nextProvider);
    updateCoachKeyBadge();
  });

  el.saveGeminiKeyBtn.addEventListener('click', () => {
    const p = el.aiProviderSelect.value              ;
    const val = el.geminiKeyInput.value;
    if (p === 'groq') {
      store.setAiConfig({ provider: 'groq', groqKey: val });
    } else if (p === 'openai') {
      store.setAiConfig({
        provider: 'openai',
        openaiKey: val,
        openaiEndpoint: el.openaiEndpointInput.value,
        openaiModel: el.openaiModelInput.value
      });
    } else {
      store.setAiConfig({ provider: 'gemini', geminiKey: val });
    }
    updateCoachKeyBadge();
    showToast('AI provider settings saved locally.');
    if (getActiveAiParams().apiKey) {
      if (returnToStudyId) {
        const studyId = returnToStudyId;
        returnToStudyId = '';
        openStudyDrawer(studyId, 'coach');
      } else {
        switchCoachTab('practice');
      }
    }
  });

  el.clearGeminiKeyBtn.addEventListener('click', () => {
    const p = el.aiProviderSelect.value              ;
    if (p === 'groq') store.setAiConfig({ groqKey: '' });
    else if (p === 'openai') store.setAiConfig({ openaiKey: '' });
    else store.setAiConfig({ geminiKey: '' });
    el.geminiKeyInput.value = '';
    updateCoachKeyBadge();
    showToast('API key cleared.');
  });

  el.submitCoachBtn.addEventListener('click', async () => {
    await runAndRenderCoachEvaluation(
      el.coachQuestionInput.value,
      el.coachRubricInput.value,
      el.coachAnswerInput.value,
      el.coachOutput
    );
  });

  const params = new URLSearchParams(window.location.search);
  const paramProfile = params.get('profile');
  if (paramProfile && profiles.some((p) => p.id === paramProfile)) {
    activeProfileId = paramProfile;
  }

  try {
    renderAll();
  } catch {
    renderKpisAndMeters();
    renderArena();
  }

  void syncRemote().then(() => {
    const jobId = params.get('job');
    if (jobId) {
      const targetJob = activeJobs().find((j) => j.id === jobId);
      if (targetJob) {
        switchTab('jd-matcher');
        el.customJdTitle.value = `${targetJob.title} @ ${targetJob.company}`;
        el.customJdText.value = targetJob.description || targetJob.title;
        runJdAnalysis(targetJob.title, targetJob.description, targetJob.tags);
      }
    }
  });

  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}
})();
