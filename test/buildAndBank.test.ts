import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { validateQuestionBank } from '../src/core/questionEngine.ts';
import { buildSite } from '../src/build.ts';
import type { QuestionItem } from '../src/core/types.ts';

const expectedPowerPlatformTags = [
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

describe('[HF-010, EC-004, REG-001] Curated Power Platform Bank & Static Build', () => {
  it('ships a rich, valid Power Platform bank covering all 10 profile tags with free verified resources [EC-004]', () => {
    const bankPath = path.resolve('src/data/power-platform.json');
    assert.ok(fs.existsSync(bankPath), 'src/data/power-platform.json must exist');

    const questions = JSON.parse(fs.readFileSync(bankPath, 'utf-8')) as QuestionItem[];
    assert.ok(questions.length >= 60, `Expected at least 60 curated Power Platform questions, got ${questions.length}`);

    const validation = validateQuestionBank(questions);
    assert.strictEqual(validation.valid, true, `Bank validation failed: ${validation.errors.join('; ')}`);

    const coveredTags = new Set(questions.flatMap((q) => q.tags));
    for (const tag of expectedPowerPlatformTags) {
      assert.ok(coveredTags.has(tag), `Question bank must cover profile tag ${tag}`);
      const tagCount = questions.filter((q) => q.tags.includes(tag)).length;
      assert.ok(tagCount >= 4, `Expected at least 4 questions for tag ${tag}, got ${tagCount}`);
    }

    const formats = new Set(questions.map((q) => q.format));
    assert.ok(formats.has('follow-up'), 'Must include follow-up chain questions');
    assert.ok(formats.has('spot-bug'), 'Must include spot-bug questions');
    assert.ok(formats.has('architecture'), 'Must include architecture scenario questions');
  });

  it('builds complete static GitHub Pages bundle to output directory [HF-010 & REG-001]', async () => {
    const tempOut = path.resolve('test-dist-docs');
    try {
      const result = buildSite(tempOut);
      const requiredFiles = [
        'index.html',
        'styles.css',
        'app.js',
        '.nojekyll',
        'favicon.svg',
        'manifest.webmanifest',
        'sw.js',
        path.join('data', 'power-platform.json'),
        path.join('data', 'fallback-profiles.json'),
        path.join('data', 'fallback-jobs.json')
      ];

      for (const rel of requiredFiles) {
        const full = path.join(tempOut, rel);
        assert.ok(fs.existsSync(full), `Expected built artifact: ${rel}`);
      }

      const html = fs.readFileSync(result.indexPath, 'utf-8');
      assert.ok(html.includes('Interview Prep Hub'), 'index.html must contain app title');
      assert.ok(html.includes('id="profile-select"'), 'index.html must contain profile selector');
      assert.ok(html.includes('id="tab-arena"'), 'index.html must contain Topic & Drill Arena tab');
      assert.ok(html.includes('id="tab-jd-matcher"'), 'index.html must contain JD Prep Matcher tab');
      assert.ok(html.includes('id="tab-retro-vault"'), 'index.html must contain Retro Vault tab');
      assert.ok(html.includes('id="ai-coach-drawer"'), 'index.html must contain AI Coach drawer');
      assert.ok(html.includes('id="coach-tab-practice"'), 'AI Coach drawer must have Practice tab');
      assert.ok(html.includes('id="coach-tab-settings"'), 'AI Coach drawer must have API Key settings tab');
      assert.ok(html.includes('id="coach-panel-practice"'), 'AI Coach drawer must have Practice panel');
      assert.ok(html.includes('id="coach-panel-settings"'), 'AI Coach drawer must have API Key settings panel');
      assert.ok(html.includes('id="pagination-bar"'), 'index.html must contain pagination bar (HF-015)');
      assert.ok(html.includes('id="study-drawer"'), 'index.html must contain Focus Study Drawer (HF-016)');
      assert.ok(html.includes('study-modal'), 'Study container must use centered study-modal layout (HF-016)');
      assert.ok(html.includes('study-body-split'), 'Study modal must include 2-column split container (HF-016)');
      assert.ok(html.includes('id="study-tab-answer"'), 'Study modal must have Answer tab');
      assert.ok(html.includes('id="study-tab-followups"'), 'Study modal must have Follow-Ups tab');
      assert.ok(html.includes('id="study-tab-links"'), 'Study modal must have Free Links tab');
      assert.ok(html.includes('id="study-tab-coach"'), 'Study modal must have inline AI Coach tab (HF-017)');
      assert.strictEqual(html.includes('id="study-ai-coach-btn"'), false, 'Study modal must not duplicate AI Coach button in left pane');
      assert.ok(html.includes('id="study-panel-coach"'), 'Study modal must have inline AI Coach panel (HF-017)');
      assert.ok(html.includes('id="study-coach-submit-btn"'), 'Study modal must have inline AI Coach submit button (HF-017)');
      assert.ok(html.includes('id="study-prev-btn"'), 'Study modal must have Prev navigation button');
      assert.ok(html.includes('id="study-next-btn"'), 'Study modal must have Next navigation button');
      assert.strictEqual(/\{\{[A-Z0-9_]+\}\}/.test(html), false, 'index.html must not contain unreplaced placeholders');
      assert.ok(/<button[^>]*id="theme-toggle"[^>]*>[\s\S]*?<svg\b/i.test(html), '#theme-toggle must render an SVG icon instead of plain text');

      const js = fs.readFileSync(result.jsPath, 'utf-8');
      assert.ok(js.includes('evaluateAnswerWithGemini'), 'app.js bundle must include Gemini client logic');
      assert.ok(js.includes('matchJobToQuestions'), 'app.js bundle must include JD matcher logic');
      assert.ok(js.includes('saveBackupToGist'), 'app.js bundle must include GitHub Gist sync logic');
      assert.strictEqual(js.includes('import '), false, 'Bundled app.js must not contain raw ESM import statements for file:// resilience');
      execFileSync('node', ['--check', result.jsPath]);

      const appTs = fs.readFileSync(path.resolve('src/client/app.ts'), 'utf-8');
      const idMatches = [...appTs.matchAll(/document\.getElementById\(['"]([a-z0-9-]+)['"]\)/gi)];
      assert.ok(idMatches.length >= 20, 'Expected DOM bindings in app.ts');
      for (const match of idMatches) {
        const id = match[1];
        assert.ok(html.includes(`id="${id}"`), `Built index.html missing element id="${id}" required by app.ts`);
      }

      const bootMatch = html.match(/<script id="bootstrap-data" type="application\/json">([\s\S]*?)<\/script>/);
      assert.ok(bootMatch, 'index.html must include bootstrap-data JSON script');
      const bootData = JSON.parse(bootMatch[1]);
      assert.ok(Array.isArray(bootData.fallbackProfiles?.profiles), 'bootstrap fallbackProfiles.profiles must exist');
      assert.deepStrictEqual(
        bootData.fallbackProfiles.profiles.map((p: { id: string }) => p.id),
        ['power-platform', 'full-stack'],
        'bootstrap fallbackProfiles must include only power-platform and full-stack (HF-018)'
      );
      assert.ok(bootData.fallbackJobs?.jobsByProfile, 'bootstrap fallbackJobs.jobsByProfile must exist');
      assert.ok(appTs.includes('bootstrap.fallbackProfiles'), 'app.ts must read bootstrap.fallbackProfiles');

      const css = fs.readFileSync(result.cssPath, 'utf-8');
      assert.ok(css.includes('[hidden]') && css.includes('display: none !important'), 'styles.css must enforce [hidden] { display: none !important }');
      assert.ok(css.includes('.modal-open') && css.includes('overflow: hidden'), 'styles.css must lock background scroll with .modal-open (EC-008)');
      assert.ok(css.includes('.study-modal'), 'styles.css must define centered .study-modal layout (HF-016)');
      assert.ok(css.includes('.study-body-split'), 'styles.css must define 2-column .study-body-split layout (HF-016)');
      assert.ok(css.includes('100dvh'), 'styles.css must use 100dvh for full-height mobile modal/drawer fit (EC-005)');
      assert.ok(css.includes('@media (max-width: 640px)') && css.includes('.readiness-grid'), 'styles.css must customize .readiness-grid swipeable row on <=640px mobile (EC-005)');
      assert.ok(appTs.includes('modal-open'), 'app.ts must toggle .modal-open scroll lock on overlay drawers/modals (EC-008)');

      const cssMatch = html.match(/href="styles\.css\?v=([a-f0-9]{8})"/);
      const jsMatch = html.match(/src="app\.js\?v=([a-f0-9]{8})"/);
      assert.ok(cssMatch && jsMatch, 'index.html must include cache-busted styles.css?v=<hash> and app.js?v=<hash> (EC-009)');
      assert.strictEqual(cssMatch[1], jsMatch[1], 'styles.css and app.js cache-bust hashes must match (EC-009)');

      const sw = fs.readFileSync(path.join(tempOut, 'sw.js'), 'utf-8');
      assert.ok(sw.includes(cssMatch[1]), 'sw.js CACHE_NAME/assets must include matching build hash (EC-009)');
      assert.ok(sw.includes("if (!event.request.url.startsWith(self.location.origin)) return"), 'sw.js must not intercept cross-origin fetches (EC-009)');
      assert.ok(sw.includes('no-cache'), 'sw.js must revalidate same-origin assets with no-cache (EC-009)');

      // Contract check: every store.<method> call in app.ts must exist on createStorageStore
      const { createStorageStore } = await import('../src/core/storageModel.ts');
      const storeInstance = createStorageStore(null) as Record<string, unknown>;
      const storeCalls = [...appTs.matchAll(/store\.(\w+)\s*\(/g)].map((m) => m[1]);
      assert.ok(storeCalls.length >= 8, 'Expected store method calls in app.ts');
      for (const method of storeCalls) {
        assert.strictEqual(typeof storeInstance[method], 'function', `createStorageStore missing method "${method}" called by app.ts`);
      }
    } finally {
      if (fs.existsSync(tempOut)) {
        fs.rmSync(tempOut, { recursive: true, force: true });
      }
    }
  });
});
