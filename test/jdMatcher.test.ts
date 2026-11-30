import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  computeTagDemandHeatmap,
  extractSkillsFromText,
  matchJobToQuestions
} from '../src/core/jdMatcher.ts';
import type { PortalJobItem, QuestionItem } from '../src/core/types.ts';

const skillTags = [
  '[Canvas Apps]',
  '[Power Automate]',
  '[Dataverse]',
  '[SharePoint Online]',
  '[M365 / PL-400]',
  '[Copilot Studio]',
  '[Model-Driven]',
  '[Power Pages]',
  '[PCF]',
  '[Dynamics 365]'
];

const sampleJobs: PortalJobItem[] = [
  {
    id: 'job-1',
    profileId: 'power-platform',
    title: 'Senior Power Platform Developer',
    company: 'Contoso',
    location: 'Bengaluru, India',
    url: 'https://example.com/1',
    tags: ['[Canvas Apps]', '[Dataverse]', '[Power Automate]'],
    source: 'jsearch-linkedin',
    description: 'Looking for PL-400 certified Power Platform engineer with delegation tuning, PCF controls, and ALM pipelines.',
    scrapedAt: '2026-11-30T10:00:00Z',
    dateGroup: '2026-11-30',
    dateLabel: "Today's Batch",
    tier: 'domestic'
  },
  {
    id: 'job-2',
    profileId: 'power-platform',
    title: 'Power Automate & SharePoint Consultant',
    company: 'Fabrikam',
    location: 'Remote',
    url: 'https://example.com/2',
    tags: ['[Power Automate]', '[SharePoint Online]'],
    source: 'remotive',
    description: 'Build cloud flows with trigger conditions and SharePoint lists.',
    scrapedAt: '2026-11-29T10:00:00Z',
    dateGroup: '2026-11-29',
    dateLabel: 'Yesterday',
    tier: 'remote'
  }
];

const questions: QuestionItem[] = [
  {
    id: 'q-delegation',
    profileId: 'power-platform',
    title: 'Canvas Delegation & Performance',
    tags: ['[Canvas Apps]', '[SharePoint Online]'],
    difficulty: 'mid',
    format: 'concept',
    frequency: 'high',
    question: 'How does delegation work in Canvas Apps?',
    seniorAnswer: 'Offloads filtering to backend.',
    juniorTrap: 'Raise limit to 2000.',
    resources: [
      { title: 'Delegation Docs', creator: 'Microsoft Learn', type: 'docs', url: 'https://learn.microsoft.com/en-us/power-apps/maker/canvas-apps/delegation-overview', isFree: true }
    ]
  },
  {
    id: 'q-alm-pcf',
    profileId: 'power-platform',
    title: 'PCF Lifecycle & ALM Pipelines',
    tags: ['[PCF]', '[M365 / PL-400]'],
    difficulty: 'senior',
    format: 'architecture',
    frequency: 'high',
    question: 'Explain PCF init/updateView and PL-400 ALM pipelines.',
    seniorAnswer: 'init sets up container, updateView reacts to property bag changes.',
    juniorTrap: 'Loading dataset in init.',
    resources: [
      { title: 'PCF Docs', creator: 'Microsoft Learn', type: 'docs', url: 'https://learn.microsoft.com/en-us/power-apps/developer/component-framework/reference/control', isFree: true }
    ]
  },
  {
    id: 'q-copilot',
    profileId: 'power-platform',
    title: 'Copilot Studio Grounding',
    tags: ['[Copilot Studio]'],
    difficulty: 'senior',
    format: 'concept',
    frequency: 'medium',
    question: 'How do you ground Copilot Studio in Dataverse?',
    seniorAnswer: 'Configure Dataverse knowledge source and deterministic actions.',
    juniorTrap: 'Using generative answers for transactional writes.',
    resources: [
      { title: 'Copilot Studio', creator: 'Lisa Crosbie', type: 'video', url: 'https://www.youtube.com/watch?v=DHTU6wYkSNM', isFree: true }
    ]
  }
];

describe('[HF-007 & EC-003] JD Matcher & Market Demand Heatmap', () => {
  it('computes tag demand counts sorted descending [HF-007]', () => {
    const heatmap = computeTagDemandHeatmap(sampleJobs, skillTags);
    assert.strictEqual(heatmap[0].tag, '[Power Automate]');
    assert.strictEqual(heatmap[0].count, 2);
    assert.strictEqual(heatmap[0].percent, 100);
  });

  it('extracts skills with accurate boundaries without false positives [EC-003]', () => {
    const extracted = extractSkillsFromText(
      'Need JavaScript, TypeScript, PL-400, D365, Power Pages, and PCF experience.',
      ['[Canvas Apps]', '[M365 / PL-400]', '[Dynamics 365]', '[Power Pages]', '[PCF]', '[Java]']
    );
    assert.ok(extracted.includes('[M365 / PL-400]'));
    assert.ok(extracted.includes('[Dynamics 365]'));
    assert.ok(extracted.includes('[Power Pages]'));
    assert.ok(extracted.includes('[PCF]'));
    assert.strictEqual(extracted.includes('[Java]'), false, 'JavaScript must not match [Java]');
  });

  it('matches a job description to ranked questions and flags uncovered tag gaps [HF-007]', () => {
    const result = matchJobToQuestions(
      {
        title: sampleJobs[0].title,
        description: sampleJobs[0].description,
        existingTags: sampleJobs[0].tags
      },
      questions,
      skillTags
    );

    assert.ok(result.detectedTags.includes('[Canvas Apps]'));
    assert.ok(result.detectedTags.includes('[PCF]'));
    assert.ok(result.detectedTags.includes('[M365 / PL-400]'));
    assert.ok(result.matchedQuestions.length >= 2);
    assert.strictEqual(result.matchedQuestions[0].question.id, 'q-alm-pcf');
    // [Dataverse] and [Power Automate] have no matching question in this minimal 3-question test fixture -> flagged as uncovered gaps
    assert.ok(result.uncoveredTags.includes('[Dataverse]'));
    assert.ok(result.uncoveredTags.includes('[Power Automate]'));
  });
});
