import type {
  DifficultyLevel,
  MasteryMap,
  MasteryStatus,
  PersonalBookmark,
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
  geminiKey: 'iph_gemini_key_v1',
  theme: 'iph_theme_v1',
  bridgeUrl: 'iph_bridge_url_v1'
};

export interface BackupPayload {
  version: number;
  exportedAt: string;
  mastery: MasteryMap;
  bookmarks: PersonalBookmark[];
  retros: RetroEntry[];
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

  const exportBackupJson = (): string => {
    const payload: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      mastery: getMasteryMap(),
      bookmarks: getAllBookmarks(),
      retros: getRetros()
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
    return { ok: true, importedRetros: obj.retros.length };
  };

  const getGeminiKey = (): string => readRaw(KEYS.geminiKey) || '';
  const setGeminiKey = (key: string): void => {
    const trimmed = (key || '').trim();
    if (!trimmed) removeRaw(KEYS.geminiKey);
    else writeRaw(KEYS.geminiKey, trimmed);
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
    exportBackupJson,
    importBackupJson,
    getGeminiKey,
    setGeminiKey,
    getTheme,
    setTheme,
    getBridgeUrl,
    setBridgeUrl
  };
}
