import type {
  DifficultyLevel,
  GeminiGeneratedQuestion,
  MasteryMap,
  MasteryStatus,
  PersonalBookmark,
  QuestionFormat,
  QuestionItem,
  RetroEntry
} from './types.ts';
import { isSafeHttpUrl } from './urlUtils.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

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

export interface AiConfigState {
  provider: 'gemini' | 'groq' | 'openai';
  geminiKey?: string;
  groqKey?: string;
  openaiKey?: string;
  openaiEndpoint?: string;
  openaiModel?: string;
}

export interface CachedJdQuestionsEntry {
  modelUsed?: string;
  questions: GeminiGeneratedQuestion[];
  cachedAt?: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  mastery: MasteryMap;
  bookmarks: PersonalBookmark[];
  retros: RetroEntry[];
  customQuestions?: QuestionItem[];
  jdAiCache?: Record<string, CachedJdQuestionsEntry>;
}

export function createStorageStore(storage?: StorageLike) {
  const memoryFallback = new Map<string, string>();

  const readRaw = (key: string): string | null => {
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

  const writeRaw = (key: string, value: string): void => {
    memoryFallback.set(key, value);
    try {
      storage?.setItem(key, value);
    } catch {
      // Ignore quota/security storage failures
    }
  };

  const removeRaw = (key: string): void => {
    memoryFallback.delete(key);
    try {
      storage?.removeItem(key);
    } catch {
      // Ignore security errors
    }
  };

  const readJson = <T>(key: string, fallback: T): T => {
    const raw = readRaw(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  const getMasteryMap = (): MasteryMap => readJson<MasteryMap>(KEYS.mastery, {});

  const setMastery = (questionId: string, status: MasteryStatus): MasteryMap => {
    const map = getMasteryMap();
    map[questionId] = status;
    writeRaw(KEYS.mastery, JSON.stringify(map));
    return map;
  };

  const getAllBookmarks = (): PersonalBookmark[] =>
    readJson<PersonalBookmark[]>(KEYS.bookmarks, []);

  const getBookmarks = (questionId: string): PersonalBookmark[] =>
    getAllBookmarks().filter((b) => b.questionId === questionId);

  const addBookmark = (
    questionId: string,
    input: { title: string; url: string; note: string }
  ): { ok: boolean; error?: string; bookmark?: PersonalBookmark } => {
    const title = (input.title || '').trim();
    const url = (input.url || '').trim();
    const note = (input.note || '').trim();

    if (!title) {
      return { ok: false, error: 'Resource title is required.' };
    }
    if (!isSafeHttpUrl(url)) {
      return { ok: false, error: 'URL must start with http:// or https://.' };
    }

    const bookmark: PersonalBookmark = {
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

  const removeBookmark = (id: string): void => {
    const filtered = getAllBookmarks().filter((b) => b.id !== id);
    writeRaw(KEYS.bookmarks, JSON.stringify(filtered));
  };

  const getRetros = (): RetroEntry[] => readJson<RetroEntry[]>(KEYS.retros, []);

  const addRetro = (input: {
    company: string;
    round: string;
    tags: string[];
    difficulty: DifficultyLevel;
    rating: number;
    question: string;
    notes: string;
  }): { ok: boolean; error?: string; entry?: RetroEntry } => {
    const company = (input.company || '').trim();
    const question = (input.question || '').trim();
    const rating = Number(input.rating);

    if (!company) return { ok: false, error: 'Company name is required.' };
    if (!question) return { ok: false, error: 'Question text is required.' };
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return { ok: false, error: 'Self-rating must be between 1 and 5.' };
    }

    const entry: RetroEntry = {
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

  const deleteRetro = (id: string): void => {
    const filtered = getRetros().filter((r) => r.id !== id);
    writeRaw(KEYS.retros, JSON.stringify(filtered));
  };

  const getCustomQuestions = (profileId?: string): QuestionItem[] => {
    const all = readJson<QuestionItem[]>(KEYS.customQuestions, []);
    return profileId ? all.filter((q) => q.profileId === profileId) : all;
  };

  const addCustomQuestion = (input: {
    profileId: string;
    title: string;
    tags: string[];
    difficulty?: DifficultyLevel;
    format?: QuestionFormat;
    question: string;
    seniorAnswer?: string;
    juniorTrap?: string;
    sourceLabel?: string;
  }): { ok: boolean; error?: string; question?: QuestionItem } => {
    const questionText = (input.question || '').trim();
    const title = (input.title || questionText.slice(0, 72)).trim();
    if (!questionText || !title) {
      return { ok: false, error: 'Question text is required.' };
    }

    const tags = Array.isArray(input.tags) && input.tags.length > 0 ? input.tags : ['[Power Apps Developer]'];
    const item: QuestionItem = {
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

  const deleteCustomQuestion = (id: string): void => {
    const filtered = getCustomQuestions().filter((q) => q.id !== id);
    writeRaw(KEYS.customQuestions, JSON.stringify(filtered));
  };

  const getAllJdAiCache = (): Record<string, CachedJdQuestionsEntry> =>
    readJson<Record<string, CachedJdQuestionsEntry>>(KEYS.jdAiCache, {});

  const exportBackupJson = (): string => {
    const payload: BackupPayload = {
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

  const importBackupJson = (rawJson: string): { ok: boolean; error?: string; importedRetros?: number } => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax.' };
    }

    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup payload must be a JSON object.' };
    }

    const obj = parsed as Partial<BackupPayload>;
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
      const sanitizedCache: Record<string, CachedJdQuestionsEntry> = {};
      for (const [k, v] of Object.entries(obj.jdAiCache)) {
        if (v && Array.isArray(v.questions)) {
          sanitizedCache[k] = v;
        }
      }
      writeRaw(KEYS.jdAiCache, JSON.stringify(sanitizedCache));
    }
    return { ok: true, importedRetros: obj.retros.length };
  };

  const getGeminiKey = (): string => readRaw(KEYS.geminiKey) || '';
  const setGeminiKey = (key: string): void => {
    const trimmed = (key || '').trim();
    if (!trimmed) removeRaw(KEYS.geminiKey);
    else writeRaw(KEYS.geminiKey, trimmed);
  };

  const getAiConfig = (): AiConfigState => {
    const saved = readJson<Partial<AiConfigState>>(KEYS.aiConfig, {});
    return {
      provider: saved.provider === 'groq' || saved.provider === 'openai' ? saved.provider : 'gemini',
      geminiKey: saved.geminiKey ?? getGeminiKey(),
      groqKey: saved.groqKey || '',
      openaiKey: saved.openaiKey || '',
      openaiEndpoint: saved.openaiEndpoint || 'https://api.openai.com/v1/chat/completions',
      openaiModel: saved.openaiModel || 'gpt-4o-mini'
    };
  };

  const setAiConfig = (next: Partial<AiConfigState>): AiConfigState => {
    const curr = getAiConfig();
    const merged: AiConfigState = {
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

  const getCachedJdQuestions = (cacheKey: string): CachedJdQuestionsEntry | null => {
    if (!cacheKey) return null;
    const map = readJson<Record<string, CachedJdQuestionsEntry>>(KEYS.jdAiCache, {});
    return map[cacheKey] || null;
  };

  const setCachedJdQuestions = (cacheKey: string, entry: CachedJdQuestionsEntry): void => {
    if (!cacheKey) return;
    const map = readJson<Record<string, CachedJdQuestionsEntry>>(KEYS.jdAiCache, {});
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

  const getGistToken = (): string => readRaw(KEYS.gistToken) || '';
  const setGistToken = (token: string): void => {
    const trimmed = (token || '').trim();
    if (!trimmed) removeRaw(KEYS.gistToken);
    else writeRaw(KEYS.gistToken, trimmed);
  };

  const getGistId = (): string => readRaw(KEYS.gistId) || '';
  const setGistId = (id: string): void => {
    const trimmed = (id || '').trim();
    if (!trimmed) removeRaw(KEYS.gistId);
    else writeRaw(KEYS.gistId, trimmed);
  };

  const getTheme = (): 'dark' | 'light' => (readRaw(KEYS.theme) === 'light' ? 'light' : 'dark');
  const setTheme = (theme: 'dark' | 'light'): void => writeRaw(KEYS.theme, theme);

  const getBridgeUrl = (defaultUrl: string): string => readRaw(KEYS.bridgeUrl) || defaultUrl;
  const setBridgeUrl = (url: string): void => writeRaw(KEYS.bridgeUrl, url.trim());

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
