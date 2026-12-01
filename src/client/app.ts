import type {
  GeminiGeneratedQuestion,
  MasteryStatus,
  PortalData,
  PortalJobItem,
  PublicProfileSummary,
  PublicProfilesExport,
  QuestionFilterOptions,
  QuestionItem
} from '../core/types.ts';
import { escapeHtml, isSafeHttpUrl } from '../core/urlUtils.ts';
import {
  computeReadinessStats,
  filterQuestions,
  formatAnswerPoints,
  getWeakSpotQuestions,
  paginateItems
} from '../core/questionEngine.ts';
import { computeTagDemandHeatmap, matchJobToQuestions } from '../core/jdMatcher.ts';
import { createStorageStore } from '../core/storageModel.ts';
import { filterHubProfiles, loadBridgeData } from '../core/bridgeLoader.ts';
import {
  evaluateAnswerWithAi,
  generateQuestionsWithAi,
  type AiProvider
} from '../core/aiClient.ts';
import {
  saveBackupToGist,
  loadBackupFromGist
} from '../core/gistSyncClient.ts';

interface BootstrapPayload {
  jobBotBaseUrl: string;
  fallbackProfiles: PublicProfilesExport;
  fallbackJobs: PortalData;
  banks: Record<string, QuestionItem[]>;
}

const THEME_KEY = 'interview_prep_hub_theme';

function initApp(): void {
  const bootstrapEl = document.getElementById('bootstrap-data');
  if (!bootstrapEl?.textContent) return;

  const bootstrap = JSON.parse(bootstrapEl.textContent) as BootstrapPayload;
  const store = createStorageStore(typeof window !== 'undefined' ? window.localStorage : null);

  let profiles: PublicProfileSummary[] = filterHubProfiles(bootstrap.fallbackProfiles.profiles);
  let jobsByProfile: Record<string, PortalJobItem[]> = bootstrap.fallbackJobs.jobsByProfile;
  let activeProfileId = 'power-platform';
  let activeTab = 'arena';
  let weakSpotMode = false;
  let currentPage = 1;
  let pageSize = 10;
  let activeStudyId = '';
  let returnToStudyId = '';
  let activeStudyTab: 'answer' | 'followups' | 'links' | 'coach' = 'answer';
  let showBookmarkForm = false;
  const followUpProgress = new Map<string, number>();
  let lastAiQuestions: GeminiGeneratedQuestion[] = [];
  let selectedJobId = '';

  const el = {
    syncBadge: document.getElementById('sync-badge') as HTMLElement,
    retrySyncBtn: document.getElementById('retry-sync-btn') as HTMLButtonElement,
    profileSelect: document.getElementById('profile-select') as HTMLSelectElement,
    themeToggle: document.getElementById('theme-toggle') as HTMLButtonElement,
    profileBandBadge: document.getElementById('profile-band-badge') as HTMLElement,
    heroTitle: document.getElementById('hero-title') as HTMLElement,
    heroSubtitle: document.getElementById('hero-subtitle') as HTMLElement,
    kpiReadiness: document.getElementById('kpi-readiness') as HTMLElement,
    kpiMastered: document.getElementById('kpi-mastered') as HTMLElement,
    kpiNeedsWork: document.getElementById('kpi-needs-work') as HTMLElement,
    kpiJobsCount: document.getElementById('kpi-jobs-count') as HTMLElement,
    readinessBars: document.getElementById('readiness-bars') as HTMLElement,
    searchInput: document.getElementById('search-input') as HTMLInputElement,
    filterTag: document.getElementById('filter-tag') as HTMLSelectElement,
    filterDifficulty: document.getElementById('filter-difficulty') as HTMLSelectElement,
    filterFormat: document.getElementById('filter-format') as HTMLSelectElement,
    filterMastery: document.getElementById('filter-mastery') as HTMLSelectElement,
    drillWeakBtn: document.getElementById('drill-weak-btn') as HTMLButtonElement,
    resetFiltersBtn: document.getElementById('reset-filters-btn') as HTMLButtonElement,
    arenaMeta: document.getElementById('arena-results-meta') as HTMLElement,
    pageSizeSelect: document.getElementById('page-size-select') as HTMLSelectElement,
    questionsContainer: document.getElementById('questions-container') as HTMLElement,
    paginationBar: document.getElementById('pagination-bar') as HTMLElement,
    studyDrawer: document.getElementById('study-drawer') as HTMLElement,
    studyBadges: document.getElementById('study-badges') as HTMLElement,
    studyTitle: document.getElementById('study-title') as HTMLElement,
    studyPrevBtn: document.getElementById('study-prev-btn') as HTMLButtonElement,
    studyNextBtn: document.getElementById('study-next-btn') as HTMLButtonElement,
    closeStudyDrawerBtn: document.getElementById('close-study-drawer-btn') as HTMLButtonElement,
    studyQuestionText: document.getElementById('study-question-text') as HTMLElement,
    studyMasteryPills: document.getElementById('study-mastery-pills') as HTMLElement,
    studyTabAnswer: document.getElementById('study-tab-answer') as HTMLButtonElement,
    studyTabFollowups: document.getElementById('study-tab-followups') as HTMLButtonElement,
    studyTabLinks: document.getElementById('study-tab-links') as HTMLButtonElement,
    studyTabCoach: document.getElementById('study-tab-coach') as HTMLButtonElement,
    studyPanelAnswer: document.getElementById('study-panel-answer') as HTMLElement,
    studyPanelFollowups: document.getElementById('study-panel-followups') as HTMLElement,
    studyPanelLinks: document.getElementById('study-panel-links') as HTMLElement,
    studyPanelCoach: document.getElementById('study-panel-coach') as HTMLElement,
    studyCoachKeyBadge: document.getElementById('study-coach-key-badge') as HTMLElement,
    studyCoachOpenKeyBtn: document.getElementById('study-coach-open-key-btn') as HTMLButtonElement,
    studyCoachAnswerInput: document.getElementById('study-coach-answer-input') as HTMLTextAreaElement,
    studyCoachSubmitBtn: document.getElementById('study-coach-submit-btn') as HTMLButtonElement,
    studyCoachOutput: document.getElementById('study-coach-output') as HTMLElement,
    jdHeatmap: document.getElementById('jd-heatmap') as HTMLElement,
    liveJobsList: document.getElementById('live-jobs-list') as HTMLElement,
    customJdTitle: document.getElementById('custom-jd-title') as HTMLInputElement,
    customJdText: document.getElementById('custom-jd-text') as HTMLTextAreaElement,
    analyzeJdBtn: document.getElementById('analyze-jd-btn') as HTMLButtonElement,
    aiGenerateJdBtn: document.getElementById('ai-generate-jd-btn') as HTMLButtonElement,
    jdMatchResults: document.getElementById('jd-match-results') as HTMLElement,
    retroForm: document.getElementById('retro-form') as HTMLFormElement,
    retroCompany: document.getElementById('retro-company') as HTMLInputElement,
    retroRound: document.getElementById('retro-round') as HTMLInputElement,
    retroTags: document.getElementById('retro-tags') as HTMLInputElement,
    retroDifficulty: document.getElementById('retro-difficulty') as HTMLSelectElement,
    retroRating: document.getElementById('retro-rating') as HTMLSelectElement,
    retroQuestion: document.getElementById('retro-question') as HTMLTextAreaElement,
    retroNotes: document.getElementById('retro-notes') as HTMLTextAreaElement,
    retroSearch: document.getElementById('retro-search') as HTMLInputElement,
    retroList: document.getElementById('retro-list') as HTMLElement,
    exportBackupBtn: document.getElementById('export-backup-btn') as HTMLButtonElement,
    importBackupInput: document.getElementById('import-backup-input') as HTMLInputElement,
    openAiCoachBtn: document.getElementById('open-ai-coach-btn') as HTMLButtonElement,
    closeAiDrawerBtn: document.getElementById('close-ai-drawer-btn') as HTMLButtonElement,
    coachTabPractice: document.getElementById('coach-tab-practice') as HTMLButtonElement,
    coachTabSettings: document.getElementById('coach-tab-settings') as HTMLButtonElement,
    coachPanelPractice: document.getElementById('coach-panel-practice') as HTMLElement,
    coachPanelSettings: document.getElementById('coach-panel-settings') as HTMLElement,
    coachKeyBadge: document.getElementById('coach-key-badge') as HTMLElement,
    openCloudSyncBtn: document.getElementById('open-cloud-sync-btn') as HTMLButtonElement,
    closeCloudDrawerBtn: document.getElementById('close-cloud-drawer-btn') as HTMLButtonElement,
    cloudSyncDrawer: document.getElementById('cloud-sync-drawer') as HTMLElement,
    gistTokenInput: document.getElementById('gist-token-input') as HTMLInputElement,
    saveGistTokenBtn: document.getElementById('save-gist-token-btn') as HTMLButtonElement,
    clearGistTokenBtn: document.getElementById('clear-gist-token-btn') as HTMLButtonElement,
    gistSaveBtn: document.getElementById('gist-save-btn') as HTMLButtonElement,
    gistLoadBtn: document.getElementById('gist-load-btn') as HTMLButtonElement,
    cloudSyncStatus: document.getElementById('cloud-sync-status') as HTMLElement,
    drawerOverlay: document.getElementById('drawer-overlay') as HTMLElement,
    aiDrawer: document.getElementById('ai-coach-drawer') as HTMLElement,
    aiProviderSelect: document.getElementById('ai-provider-select') as HTMLSelectElement,
    aiKeyLabel: document.getElementById('ai-key-label') as HTMLElement,
    openaiCustomFields: document.getElementById('openai-custom-fields') as HTMLElement,
    openaiEndpointInput: document.getElementById('openai-endpoint-input') as HTMLInputElement,
    openaiModelInput: document.getElementById('openai-model-input') as HTMLInputElement,
    geminiKeyInput: document.getElementById('gemini-key-input') as HTMLInputElement,
    saveGeminiKeyBtn: document.getElementById('save-gemini-key-btn') as HTMLButtonElement,
    clearGeminiKeyBtn: document.getElementById('clear-gemini-key-btn') as HTMLButtonElement,
    coachQuestionInput: document.getElementById('coach-question-input') as HTMLTextAreaElement,
    coachRubricInput: document.getElementById('coach-rubric-input') as HTMLInputElement,
    coachAnswerInput: document.getElementById('coach-answer-input') as HTMLTextAreaElement,
    submitCoachBtn: document.getElementById('submit-coach-btn') as HTMLButtonElement,
    coachOutput: document.getElementById('coach-output') as HTMLElement,
    toast: document.getElementById('toast') as HTMLElement
  };

  function showToast(msg: string): void {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    setTimeout(() => {
      el.toast.hidden = true;
    }, 3200);
  }

  function activeProfile(): PublicProfileSummary {
    return profiles.find((p) => p.id === activeProfileId) || profiles[0];
  }

  function activeBank(): QuestionItem[] {
    const curated = bootstrap.banks[activeProfileId] || [];
    const custom = store.getCustomQuestions(activeProfileId);
    return [...custom, ...curated];
  }

  function activeJobs(): PortalJobItem[] {
    return jobsByProfile[activeProfileId] || [];
  }

  const SUN_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>';
  const MOON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';

  function applyTheme(theme: string): void {
    document.documentElement.setAttribute('data-theme', theme);
    el.themeToggle.innerHTML = theme === 'light' ? MOON_SVG : SUN_SVG;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage failures
    }
  }

  function renderProfileControls(): void {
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

  function renderKpisAndMeters(): void {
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

  function renderMasteryPillsHtml(qid: string, status: MasteryStatus): string {
    return (['needs-work', 'confident', 'mastered'] as const)
      .map(
        (st) => `
          <button class="mastery-btn ${status === st ? 'active' : ''}" data-qid="${escapeHtml(qid)}" data-status="${st}" type="button">
            ${st === 'needs-work' ? 'Needs Work' : st === 'confident' ? 'Confident' : 'Mastered'}
          </button>`
      )
      .join('');
  }

  function getFilteredArenaItems(): QuestionItem[] {
    const bank = activeBank();
    if (bank.length === 0) return [];
    const mastery = store.getMasteryMap();
    const filters: QuestionFilterOptions = {
      tag: el.filterTag.value,
      difficulty: el.filterDifficulty.value as QuestionFilterOptions['difficulty'],
      format: el.filterFormat.value as QuestionFilterOptions['format'],
      mastery: el.filterMastery.value as QuestionFilterOptions['mastery'],
      query: el.searchInput.value
    };
    const filtered = filterQuestions(bank, filters, mastery);
    return weakSpotMode ? getWeakSpotQuestions(filtered, mastery) : filtered;
  }

  function renderPagination(totalPages: number, page: number): void {
    if (totalPages <= 1) {
      el.paginationBar.innerHTML = '';
      el.paginationBar.hidden = true;
      return;
    }

    el.paginationBar.hidden = false;
    const pageButtons: string[] = [];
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

  function switchStudyTab(tab: 'answer' | 'followups' | 'links' | 'coach'): void {
    activeStudyTab = tab;
    const tabs: Array<['answer' | 'followups' | 'links' | 'coach', HTMLButtonElement, HTMLElement]> = [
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

  function renderStudyDrawer(): void {
    if (!activeStudyId || el.studyDrawer.hidden) return;
    const bank = activeBank();
    const q = bank.find((item) => item.id === activeStudyId);
    if (!q) {
      closeAllDrawers();
      return;
    }

    const mastery = store.getMasteryMap();
    const status: MasteryStatus = mastery[q.id] || 'unseen';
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

  function openStudyDrawer(qid: string, initialTab: 'answer' | 'followups' | 'links' | 'coach' = 'answer'): void {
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

  function renderArena(): void {
    const bank = activeBank();
    el.readinessBars.querySelectorAll<HTMLElement>('[data-filter-tag]').forEach((chip) => {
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
        const status: MasteryStatus = mastery[q.id] || 'unseen';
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

  function renderJdMatcher(): void {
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

  function runJdAnalysis(title: string, description: string, existingTags: string[] = []): void {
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

  function renderRetros(): void {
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

  function setPageScrollLocked(locked: boolean): void {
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

  function revealOverlayTarget(targetEl: HTMLElement): void {
    el.drawerOverlay.hidden = false;
    targetEl.hidden = false;
    setPageScrollLocked(true);
  }

  function closeAllDrawers(): void {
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

  function syncSettingsFieldsFromConfig(overrideProvider?: AiProvider): void {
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

  function updateCoachKeyBadge(): void {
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

  function switchCoachTab(tab: 'practice' | 'settings'): void {
    el.coachTabPractice.classList.toggle('active', tab === 'practice');
    el.coachTabSettings.classList.toggle('active', tab === 'settings');
    el.coachPanelPractice.classList.toggle('active', tab === 'practice');
    el.coachPanelSettings.classList.toggle('active', tab === 'settings');
  }

  function openAiDrawer(questionText = '', rubricText = '', forceTab?: 'practice' | 'settings'): void {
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

  function openCloudDrawer(): void {
    closeAllDrawers();
    el.gistTokenInput.value = store.getGistToken();
    revealOverlayTarget(el.cloudSyncDrawer);
  }

  function switchTab(tabId: string): void {
    activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-tab') === activeTab);
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${activeTab}`);
    });
  }

  function renderAll(): void {
    renderProfileControls();
    renderKpisAndMeters();
    renderArena();
    renderJdMatcher();
    renderRetros();
  }

  async function syncRemote(): Promise<void> {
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

  const resetFilters = (): void => {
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
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-filter-tag]');
    if (!target) return;
    el.filterTag.value = target.dataset.filterTag || 'all';
    weakSpotMode = false;
    currentPage = 1;
    renderArena();
  });

  el.paginationBar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
    if (!btn || btn.disabled) return;
    const nextPage = Number(btn.dataset.page);
    if (!Number.isFinite(nextPage) || nextPage < 1) return;
    currentPage = nextPage;
    renderArena();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  function toggleQuestionMastery(qid: string, st: MasteryStatus): void {
    const current = store.getMasteryMap()[qid];
    store.setMastery(qid, current === st ? 'unseen' : st);
    renderKpisAndMeters();
    renderArena();
  }

  el.questionsContainer.addEventListener('click', (e) => {
    const node = e.target as HTMLElement;
    if (node.id === 'empty-reset-btn') {
      resetFilters();
      return;
    }

    const masteryBtn = node.closest<HTMLElement>('.mastery-btn');
    if (masteryBtn) {
      toggleQuestionMastery(masteryBtn.dataset.qid!, masteryBtn.dataset.status as MasteryStatus);
      return;
    }

    const studyBtn = node.closest<HTMLElement>('.open-study-btn');
    if (studyBtn) {
      openStudyDrawer(studyBtn.dataset.qid!);
      return;
    }

    const delCustomBtn = node.closest<HTMLElement>('.delete-custom-btn');
    if (delCustomBtn) {
      store.deleteCustomQuestion(delCustomBtn.dataset.qid!);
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
    question: string,
    seniorRubric: string,
    candidateAnswer: string,
    outputEl: HTMLElement
  ): Promise<void> {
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
    const node = e.target as HTMLElement;

    const masteryBtn = node.closest<HTMLElement>('.mastery-btn');
    if (masteryBtn) {
      toggleQuestionMastery(masteryBtn.dataset.qid!, masteryBtn.dataset.status as MasteryStatus);
      return;
    }

    const followBtn = node.closest<HTMLElement>('.next-followup-btn');
    if (followBtn) {
      const qid = followBtn.dataset.qid!;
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

    const removeBmBtn = node.closest<HTMLElement>('.remove-bm-btn');
    if (removeBmBtn) {
      store.removeBookmark(removeBmBtn.dataset.bmid!);
      renderStudyDrawer();
    }
  });

  el.studyDrawer.addEventListener('submit', (e) => {
    const form = (e.target as HTMLElement).closest<HTMLFormElement>('.bm-form');
    if (!form) return;
    e.preventDefault();
    const qid = form.dataset.qid!;
    const title = (form.querySelector('.bm-title') as HTMLInputElement).value;
    const url = (form.querySelector('.bm-url') as HTMLInputElement).value;
    const note = (form.querySelector('.bm-note') as HTMLInputElement).value;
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
    const btn = (e.target as HTMLElement).closest<HTMLElement>('.prep-job-btn');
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

  function renderAiJdQuestions(questions: GeminiGeneratedQuestion[], modelUsed?: string, fromCache = false): void {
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

  async function triggerAiJdGeneration(forceRefresh = false): Promise<void> {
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
    const regenBtn = (e.target as HTMLElement).closest<HTMLElement>('#regen-ai-jd-btn');
    if (regenBtn) {
      void triggerAiJdGeneration(true);
      return;
    }
    const btn = (e.target as HTMLElement).closest<HTMLElement>('.promote-ai-btn');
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
      difficulty: el.retroDifficulty.value as 'mid' | 'senior',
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
    const target = e.target as HTMLElement;
    const promoteBtn = target.closest<HTMLElement>('.promote-retro-btn');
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

    const btn = target.closest<HTMLElement>('.delete-retro-btn');
    if (!btn) return;
    store.deleteRetro(btn.dataset.retroid!);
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
    const nextProvider = el.aiProviderSelect.value as AiProvider;
    store.setAiConfig({ provider: nextProvider });
    syncSettingsFieldsFromConfig(nextProvider);
    updateCoachKeyBadge();
  });

  el.saveGeminiKeyBtn.addEventListener('click', () => {
    const p = el.aiProviderSelect.value as AiProvider;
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
    const p = el.aiProviderSelect.value as AiProvider;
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
