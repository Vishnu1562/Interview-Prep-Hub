export type DifficultyLevel = 'mid' | 'senior';

export type QuestionFormat = 'concept' | 'follow-up' | 'spot-bug' | 'architecture';

export type FrequencyTier = 'high' | 'medium';

export type MasteryStatus = 'unseen' | 'needs-work' | 'confident' | 'mastered';

export interface FollowUpStep {
  prompt: string;
  answer: string;
}

export interface CuratedResource {
  title: string;
  creator: string;
  type: 'video' | 'docs' | 'guide';
  url: string;
  duration?: string;
  note?: string;
  isFree: boolean;
}

export interface QuestionItem {
  id: string;
  profileId: string;
  title: string;
  tags: string[];
  difficulty: DifficultyLevel;
  format: QuestionFormat;
  frequency: FrequencyTier;
  question: string;
  seniorAnswer: string;
  juniorTrap: string;
  codeSnippet?: string;
  followUps?: FollowUpStep[];
  resources: CuratedResource[];
  isCustom?: boolean;
  sourceLabel?: string;
}

export interface PublicProfileSummary {
  id: string;
  name: string;
  accentColor?: string;
  experience?: {
    minYears?: number;
    maxYears?: number;
  };
  queryTerms: string[];
  skillTags: string[];
  defaultTag?: string;
}

export interface PublicProfilesExport {
  generatedAt: string;
  profiles: PublicProfileSummary[];
}

export interface PortalJobItem {
  id: string;
  profileId: string;
  title: string;
  company: string;
  location: string;
  url: string;
  tags: string[];
  source: string;
  description: string;
  scrapedAt: string;
  dateGroup: string;
  dateLabel: string;
  tier: 'domestic' | 'remote';
  isTargetCompany?: boolean;
}

export interface PortalData {
  generatedAt: string;
  totalJobsCount: number;
  profiles: Array<{
    id: string;
    name: string;
    accentColor?: string;
    jobsCount: number;
  }>;
  jobsByProfile: Record<string, PortalJobItem[]>;
  allJobs: PortalJobItem[];
}

export type MasteryMap = Record<string, Exclude<MasteryStatus, 'unseen'>>;

export interface PersonalBookmark {
  id: string;
  questionId: string;
  title: string;
  url: string;
  note: string;
  createdAt: string;
}

export interface RetroEntry {
  id: string;
  company: string;
  round: string;
  tags: string[];
  difficulty: DifficultyLevel;
  rating: number;
  question: string;
  notes: string;
  createdAt: string;
}

export interface QuestionFilterOptions {
  tag?: string;
  difficulty?: DifficultyLevel | 'all';
  format?: QuestionFormat | 'all';
  mastery?: MasteryStatus | 'all';
  query?: string;
}

export interface TagReadinessStat {
  tag: string;
  total: number;
  mastered: number;
  confident: number;
  needsWork: number;
  unseen: number;
  readinessPercent: number;
}

export interface ReadinessStats {
  total: number;
  mastered: number;
  confident: number;
  needsWork: number;
  unseen: number;
  readinessPercent: number;
  byTag: Record<string, TagReadinessStat>;
}

export interface TagDemandItem {
  tag: string;
  count: number;
  percent: number;
}

export interface MatchedQuestionItem {
  question: QuestionItem;
  matchedTags: string[];
  score: number;
}

export interface JdMatchResult {
  detectedTags: string[];
  matchedQuestions: MatchedQuestionItem[];
  uncoveredTags: string[];
}

export interface GeminiEvaluation {
  score: number;
  strengths: string[];
  missingPoints: string[];
  followUpQuestion: string;
}

export interface GeminiGeneratedQuestion {
  question: string;
  focusTag: string;
  whatInterviewerTests: string;
  seniorAnswer?: string;
  juniorTrap?: string;
}
