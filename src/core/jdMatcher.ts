import type {
  JdMatchResult,
  PortalJobItem,
  QuestionItem,
  MatchedQuestionItem,
  TagDemandItem
} from './types.ts';

interface SkillPatternRule {
  tag: string;
  patterns: RegExp[];
}

const DEFAULT_SKILL_PATTERNS: SkillPatternRule[] = [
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractSkillsFromText(text: string, allowedTags: string[] = []): string[] {
  if (!text || typeof text !== 'string') return [];

  const matched = new Set<string>();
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

export function computeTagDemandHeatmap(
  jobs: PortalJobItem[],
  candidateTags: string[]
): TagDemandItem[] {
  const total = jobs.length;
  const counts = new Map<string, number>();

  for (const tag of candidateTags) {
    counts.set(tag, 0);
  }

  for (const job of jobs) {
    const jobTagSet = new Set<string>(job.tags || []);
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

export function matchJobToQuestions(
  input: { title?: string; description: string; existingTags?: string[] },
  questions: QuestionItem[],
  profileTags: string[] = []
): JdMatchResult {
  const combinedText = `${input.title || ''} ${input.description || ''}`;
  const detectedSet = new Set<string>(input.existingTags || []);

  for (const extracted of extractSkillsFromText(combinedText, profileTags)) {
    detectedSet.add(extracted);
  }

  const detectedTags = Array.from(detectedSet);
  const lowerWords = combinedText
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((w) => w.length >= 4);
  const wordSet = new Set(lowerWords);

  const ranked: MatchedQuestionItem[] = [];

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
