import { describe, it } from 'node:test';
import assert from 'node:assert';
import { isSafeHttpUrl, escapeHtml } from '../src/core/urlUtils.ts';
import {
  createStorageStore,
  type StorageLike
} from '../src/core/storageModel.ts';

class ThrowingStorage implements StorageLike {
  getItem(): string | null {
    throw new Error('SecurityError: storage disabled');
  }
  setItem(): void {
    throw new Error('QuotaExceededError');
  }
  removeItem(): void {
    throw new Error('SecurityError');
  }
}

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('[HF-005, HF-008, NF-003, NF-005, EC-001, EC-002] Storage, Retros & Security', () => {
  it('validates safe HTTP(S) URLs and rejects javascript:/data: payloads [NF-005]', () => {
    assert.strictEqual(isSafeHttpUrl('https://www.youtube.com/watch?v=abc'), true);
    assert.strictEqual(isSafeHttpUrl('http://localhost:3000'), true);
    assert.strictEqual(isSafeHttpUrl('javascript:alert(1)'), false);
    assert.strictEqual(isSafeHttpUrl('data:text/html,<script>'), false);
    assert.strictEqual(isSafeHttpUrl('not a url'), false);
  });

  it('escapes HTML special characters to prevent XSS [EC-002]', () => {
    const escaped = escapeHtml(`<img src=x onerror="alert('xss')"> & more`);
    assert.strictEqual(escaped.includes('<img'), false);
    assert.ok(escaped.includes('&lt;img'));
    assert.ok(escaped.includes('&quot;'));
    assert.ok(escaped.includes('&#039;'));
    assert.ok(escaped.includes('&amp;'));
  });

  it('survives restricted localStorage without throwing [EC-001]', () => {
    const store = createStorageStore(new ThrowingStorage());
    store.setMastery('q-1', 'mastered');
    assert.strictEqual(store.getMasteryMap()['q-1'], 'mastered');

    store.addRetro({
      company: 'Accenture',
      round: 'L2 Technical',
      tags: ['[Dataverse]'],
      difficulty: 'senior',
      rating: 4,
      question: 'Explain plugin stages',
      notes: 'Covered Pre-Validation vs Pre-Operation'
    });
    assert.strictEqual(store.getRetros().length, 1);
  });

  it('adds bookmarks safely and rejects unsafe URLs [HF-005 & NF-005]', () => {
    const store = createStorageStore(new MemoryStorage());
    const bad = store.addBookmark('q-1', {
      title: 'Evil Link',
      url: 'javascript:alert(1)',
      note: 'bad'
    });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(store.getBookmarks('q-1').length, 0);

    const good = store.addBookmark('q-1', {
      title: 'My Delegation Notes',
      url: 'https://learn.microsoft.com/en-us/power-apps/',
      note: 'Review StartsWith'
    });
    assert.strictEqual(good.ok, true);
    assert.strictEqual(store.getBookmarks('q-1').length, 1);
  });

  it('exports and imports Retro Vault JSON and rejects malformed payloads [HF-008 & NF-003]', () => {
    const store = createStorageStore(new MemoryStorage());
    store.addRetro({
      company: 'EY',
      round: 'Technical Round 1',
      tags: ['[Power Automate]'],
      difficulty: 'mid',
      rating: 5,
      question: 'How do trigger conditions save API calls?',
      notes: 'Nailed it'
    });

    const exported = store.exportBackupJson();
    const invalidRes = store.importBackupJson('{not valid json');
    assert.strictEqual(invalidRes.ok, false);
    assert.strictEqual(store.getRetros().length, 1);

    const wrongSchema = store.importBackupJson(JSON.stringify({ retros: [{ company: '' }] }));
    assert.strictEqual(wrongSchema.ok, false);
    assert.strictEqual(store.getRetros().length, 1);

    const store2 = createStorageStore(new MemoryStorage());
    const validRes = store2.importBackupJson(exported);
    assert.strictEqual(validRes.ok, true);
    assert.strictEqual(store2.getRetros().length, 1);
    assert.strictEqual(store2.getRetros()[0].company, 'EY');
  });

  it('promotes custom study questions, persists them in backups, and deletes cleanly [HF-011]', () => {
    const store = createStorageStore(new MemoryStorage()) as any;
    assert.strictEqual(typeof store.addCustomQuestion, 'function', 'addCustomQuestion must exist');
    assert.strictEqual(typeof store.getCustomQuestions, 'function', 'getCustomQuestions must exist');
    assert.strictEqual(typeof store.deleteCustomQuestion, 'function', 'deleteCustomQuestion must exist');

    const res = store.addCustomQuestion({
      profileId: 'power-platform',
      title: 'Accenture Round 2 — Custom Connector OAuth',
      tags: ['[M365 / PL-400]'],
      difficulty: 'senior',
      format: 'concept',
      question: 'How do you configure OAuth 2.0 Entra ID auth on a Custom Connector?',
      seniorAnswer: 'Register app in Entra ID, configure delegated API permissions, and set redirect URL.',
      juniorTrap: 'Using static Basic Auth credentials.',
      sourceLabel: 'From Retro'
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(store.getCustomQuestions('power-platform').length, 1);

    const backup = store.exportBackupJson();
    const store2 = createStorageStore(new MemoryStorage()) as any;
    const imported = store2.importBackupJson(backup);
    assert.strictEqual(imported.ok, true);
    assert.strictEqual(store2.getCustomQuestions('power-platform').length, 1);
    assert.strictEqual(store2.getCustomQuestions('power-platform')[0].title, 'Accenture Round 2 — Custom Connector OAuth');

    store2.deleteCustomQuestion(res.question.id);
    assert.strictEqual(store2.getCustomQuestions('power-platform').length, 0);
  });

  it('persists GitHub Gist token and gistId safely in storage [HF-012]', () => {
    const store = createStorageStore(new MemoryStorage()) as any;
    assert.strictEqual(typeof store.getGistToken, 'function', 'getGistToken must exist');
    assert.strictEqual(typeof store.setGistToken, 'function', 'setGistToken must exist');
    assert.strictEqual(typeof store.getGistId, 'function', 'getGistId must exist');
    assert.strictEqual(typeof store.setGistId, 'function', 'setGistId must exist');

    store.setGistToken('  ghp_abc123  ');
    store.setGistId('gist-xyz');
    assert.strictEqual(store.getGistToken(), 'ghp_abc123');
    assert.strictEqual(store.getGistId(), 'gist-xyz');

    store.setGistToken('');
    assert.strictEqual(store.getGistToken(), '');
  });
});
