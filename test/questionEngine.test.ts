import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  filterQuestions,
  computeReadinessStats,
  getWeakSpotQuestions,
  validateQuestionBank,
  paginateItems,
  formatAnswerPoints
} from '../src/core/questionEngine.ts';
import type { QuestionItem, MasteryMap } from '../src/core/types.ts';

const sampleQuestions: QuestionItem[] = [
  {
    id: 'pp-canvas-delegation',
    profileId: 'power-platform',
    title: 'Delegation Limits in Canvas Apps',
    tags: ['[Canvas Apps]', '[SharePoint Online]'],
    difficulty: 'mid',
    format: 'follow-up',
    frequency: 'high',
    question: 'Explain delegation in Canvas Apps and why raising the limit to 2000 is not a complete fix.',
    seniorAnswer: 'Delegation pushes Filter/Sort to the data source. Non-delegable queries only pull the first 500-2000 rows locally.',
    juniorTrap: 'Saying you just raise the data row limit to 2000 and use Search() on SharePoint.',
    followUps: [
      { prompt: 'How do you search 50,000 SharePoint rows without delegation warnings?', answer: 'Use StartsWith() or index columns + Power Automate / Dataverse.' }
    ],
    resources: [
      {
        title: 'Understand delegation in a canvas app',
        creator: 'Microsoft Learn',
        type: 'docs',
        url: 'https://learn.microsoft.com/en-us/power-apps/maker/canvas-apps/delegation-overview',
        isFree: true
      }
    ]
  },
  {
    id: 'pp-flow-trigger-loop',
    profileId: 'power-platform',
    title: 'Prevent Infinite Loops in Power Automate',
    tags: ['[Power Automate]'],
    difficulty: 'senior',
    format: 'spot-bug',
    frequency: 'high',
    question: 'A flow triggers on item modification and updates the same item. How do you stop the infinite loop?',
    seniorAnswer: 'Add a Trigger Condition (@not(equals(...))) or service-account check so the flow never triggers on its own updates.',
    juniorTrap: 'Using a Condition inside the flow body after it has already triggered and burned API calls.',
    resources: [
      {
        title: 'Power Automate Trigger Conditions',
        creator: 'Reza Dorrani',
        type: 'video',
        url: 'https://www.youtube.com/@RezaDorrani',
        isFree: true
      }
    ]
  },
  {
    id: 'pp-dataverse-security',
    profileId: 'power-platform',
    title: 'Dataverse Business Units & Security Roles',
    tags: ['[Dataverse]', '[Model-Driven]'],
    difficulty: 'senior',
    format: 'architecture',
    frequency: 'medium',
    question: 'How do Business Units, Security Role depth, and Access Teams work together?',
    seniorAnswer: 'Combine BU hierarchy with User/BU/Parent-Child/Org scopes and Access Teams for ad-hoc record sharing.',
    juniorTrap: 'Granting System Customizer or Organization-wide write to everyone.',
    resources: [
      {
        title: 'Role-based security roles for Dataverse',
        creator: 'Microsoft Learn',
        type: 'docs',
        url: 'https://learn.microsoft.com/en-us/power-platform/admin/database-security',
        isFree: true
      }
    ]
  }
];

describe('[HF-003, HF-004, HF-006, NF-004, EC-004] Question Engine', () => {
  it('filters by tag, difficulty, format, mastery, and search text [HF-003]', () => {
    const mastery: MasteryMap = {
      'pp-canvas-delegation': 'mastered',
      'pp-flow-trigger-loop': 'needs-work'
    };

    const byTag = filterQuestions(sampleQuestions, { tag: '[Power Automate]' }, mastery);
    assert.strictEqual(byTag.length, 1);
    assert.strictEqual(byTag[0].id, 'pp-flow-trigger-loop');

    const byDifficultyAndFormat = filterQuestions(
      sampleQuestions,
      { difficulty: 'senior', format: 'architecture' },
      mastery
    );
    assert.strictEqual(byDifficultyAndFormat.length, 1);
    assert.strictEqual(byDifficultyAndFormat[0].id, 'pp-dataverse-security');

    const byMastery = filterQuestions(sampleQuestions, { mastery: 'unseen' }, mastery);
    assert.strictEqual(byMastery.length, 1);
    assert.strictEqual(byMastery[0].id, 'pp-dataverse-security');

    const byQuery = filterQuestions(sampleQuestions, { query: '2000' }, mastery);
    assert.strictEqual(byQuery.length, 1);
    assert.strictEqual(byQuery[0].id, 'pp-canvas-delegation');
  });

  it('returns empty array cleanly when filters match zero items [NF-004]', () => {
    const res = filterQuestions(sampleQuestions, { tag: '[PCF]', query: 'nonexistent-xyz' }, {});
    assert.deepStrictEqual(res, []);
  });

  it('computes overall and per-tag readiness stats [HF-006]', () => {
    const mastery: MasteryMap = {
      'pp-canvas-delegation': 'mastered',
      'pp-flow-trigger-loop': 'confident'
    };
    const stats = computeReadinessStats(sampleQuestions, mastery);
    assert.strictEqual(stats.total, 3);
    assert.strictEqual(stats.mastered, 1);
    assert.strictEqual(stats.confident, 1);
    assert.strictEqual(stats.needsWork, 0);
    assert.strictEqual(stats.unseen, 1);
    // mastered = 1.0, confident = 0.6 => (1.0 + 0.6) / 3 = 53%
    assert.strictEqual(stats.readinessPercent, 53);
    assert.strictEqual(stats.byTag['[Canvas Apps]'].total, 1);
    assert.strictEqual(stats.byTag['[Canvas Apps]'].readinessPercent, 100);
  });

  it('prioritizes weak spots and high-frequency unseen items [HF-006]', () => {
    const mastery: MasteryMap = {
      'pp-canvas-delegation': 'mastered',
      'pp-flow-trigger-loop': 'needs-work'
    };
    const weak = getWeakSpotQuestions(sampleQuestions, mastery);
    assert.strictEqual(weak.length, 2);
    assert.strictEqual(weak[0].id, 'pp-flow-trigger-loop');
    assert.strictEqual(weak[1].id, 'pp-dataverse-security');
  });

  it('validates question bank invariants and rejects paid/non-https resources [EC-004]', () => {
    const ok = validateQuestionBank(sampleQuestions);
    assert.strictEqual(ok.valid, true, ok.errors.join('; '));

    const broken: QuestionItem[] = [
      {
        ...sampleQuestions[0],
        resources: [
          {
            title: 'Paid Course',
            creator: 'Someone',
            type: 'video',
            url: 'http://insecure.example.com',
            isFree: false
          }
        ]
      }
    ];
    const bad = validateQuestionBank(broken);
    assert.strictEqual(bad.valid, false);
    assert.ok(bad.errors.some((e) => e.includes('isFree')));
    assert.ok(bad.errors.some((e) => e.includes('https://')));
  });

  it('paginates questions cleanly and clamps out-of-range page numbers [HF-015 & EC-007]', () => {
    const items = Array.from({ length: 25 }, (_, i) => i + 1);

    const p1 = paginateItems(items, 1, 10);
    assert.strictEqual(p1.page, 1);
    assert.strictEqual(p1.totalPages, 3);
    assert.strictEqual(p1.items.length, 10);
    assert.strictEqual(p1.startIndex, 1);
    assert.strictEqual(p1.endIndex, 10);

    const p3 = paginateItems(items, 3, 10);
    assert.strictEqual(p3.page, 3);
    assert.deepStrictEqual(p3.items, [21, 22, 23, 24, 25]);
    assert.strictEqual(p3.startIndex, 21);
    assert.strictEqual(p3.endIndex, 25);

    const clampedHigh = paginateItems(items, 99, 10);
    assert.strictEqual(clampedHigh.page, 3);

    const empty = paginateItems([], 2, 10);
    assert.strictEqual(empty.page, 1);
    assert.strictEqual(empty.totalPages, 1);
    assert.deepStrictEqual(empty.items, []);
    assert.strictEqual(empty.startIndex, 0);
  });

  it('splits numbered or multi-sentence senior answers into scannable bullet points [HF-016]', () => {
    const numbered = 'Three fixes: (1) Traverse Dataverse lookups directly; (2) Pre-join with AddColumns(); (3) Enable Explicit Column Selection.';
    const points = formatAnswerPoints(numbered);
    assert.ok(points.length >= 3, `Expected >=3 bullet points, got ${points.length}`);
    assert.ok(points.some((p) => p.includes('Traverse Dataverse lookups')));
  });
});
