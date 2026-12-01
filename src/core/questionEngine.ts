import type {
  MasteryMap,
  MasteryStatus,
  QuestionFilterOptions,
  QuestionItem,
  ReadinessStats,
  TagReadinessStat
} from './types.ts';
import { isSafeHttpUrl } from './urlUtils.ts';

function getMasteryFor(id: string, masteryMap: MasteryMap): MasteryStatus {
  return masteryMap[id] ?? 'unseen';
}

function computePercent(mastered: number, confident: number, total: number): number {
  if (total === 0) return 0;
  return Math.round(((mastered + confident * 0.6) / total) * 100);
}

/**
 * Filters a question list by tag, difficulty, format, mastery status, and search query.
 */
export function filterQuestions(
  questions: QuestionItem[],
  filters: QuestionFilterOptions,
  masteryMap: MasteryMap = {}
): QuestionItem[] {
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
export function computeReadinessStats(
  questions: QuestionItem[],
  masteryMap: MasteryMap = {}
): ReadinessStats {
  let mastered = 0;
  let confident = 0;
  let needsWork = 0;
  let unseen = 0;

  const byTagAcc: Record<string, { total: number; mastered: number; confident: number; needsWork: number; unseen: number }> = {};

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

  const byTag: Record<string, TagReadinessStat> = {};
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
export function getWeakSpotQuestions(
  questions: QuestionItem[],
  masteryMap: MasteryMap = {}
): QuestionItem[] {
  const rank = (q: QuestionItem): number => {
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
export function validateQuestionBank(questions: QuestionItem[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const seenIds = new Set<string>();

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

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Slices an array into a single page with safe page-number clamping.
 */
export function paginateItems<T>(items: T[], requestedPage: number, pageSize = 10): PaginatedResult<T> {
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
export function formatAnswerPoints(answer: string): string[] {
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
