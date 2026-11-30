import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  GIST_BACKUP_FILENAME,
  saveBackupToGist,
  loadBackupFromGist
} from '../src/core/gistSyncClient.ts';

describe('[HF-012, NF-006, EC-006] GitHub Gist Cloud Sync', () => {
  it('rejects empty GitHub token without making network requests [NF-006]', async () => {
    let called = false;
    const res = await saveBackupToGist({
      token: '   ',
      backupJson: '{"retros":[]}',
      fetchImpl: (async () => {
        called = true;
        return new Response('{}', { status: 200 });
      }) as typeof fetch
    });

    assert.strictEqual(called, false);
    assert.strictEqual(res.ok, false);
    assert.ok(res.error?.toLowerCase().includes('token'));
  });

  it('creates a new secret Gist when none exists yet [HF-012]', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const mockFetch = async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method || 'GET', body: init?.body as string | undefined });
      if ((init?.method || 'GET') === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify({ id: 'gist-new-123' }), { status: 201 });
    };

    const res = await saveBackupToGist({
      token: 'ghp_test_token',
      backupJson: '{"version":1,"retros":[]}',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.gistId, 'gist-new-123');
    assert.strictEqual(res.created, true);

    const postCall = calls.find((c) => c.method === 'POST');
    assert.ok(postCall, 'Expected POST /gists call');
    const payload = JSON.parse(postCall.body!);
    assert.strictEqual(payload.public, false, 'Gist must be secret (public: false)');
    assert.ok(payload.files[GIST_BACKUP_FILENAME], 'Gist must store backup under fixed filename');
  });

  it('auto-discovers existing backup Gist and updates it via PATCH [HF-012]', async () => {
    let patchedUrl = '';
    const mockFetch = async (url: string, init?: RequestInit) => {
      if ((init?.method || 'GET') === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 'gist-existing-99',
              files: { [GIST_BACKUP_FILENAME]: { filename: GIST_BACKUP_FILENAME } }
            }
          ]),
          { status: 200 }
        );
      }
      if (init?.method === 'PATCH') {
        patchedUrl = url;
        return new Response(JSON.stringify({ id: 'gist-existing-99' }), { status: 200 });
      }
      return new Response('{}', { status: 500 });
    };

    const res = await saveBackupToGist({
      token: 'ghp_test_token',
      backupJson: '{"version":1,"retros":[]}',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.gistId, 'gist-existing-99');
    assert.strictEqual(res.created, false);
    assert.ok(patchedUrl.endsWith('/gists/gist-existing-99'));
  });

  it('recovers from 404 stale cachedGistId by creating a fresh secret Gist [EC-006]', async () => {
    let postCreated = false;
    const mockFetch = async (_url: string, init?: RequestInit) => {
      const method = init?.method || 'GET';
      if (method === 'PATCH') {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      if (method === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (method === 'POST') {
        postCreated = true;
        return new Response(JSON.stringify({ id: 'gist-recovered-1' }), { status: 201 });
      }
      return new Response('{}', { status: 500 });
    };

    const res = await saveBackupToGist({
      token: 'ghp_test_token',
      cachedGistId: 'stale-deleted-id',
      backupJson: '{"version":1,"retros":[]}',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(postCreated, true);
    assert.strictEqual(res.gistId, 'gist-recovered-1');
  });

  it('loads backup from auto-found Gist and handles truncated files via GET /gists/{id} [HF-012 & EC-006]', async () => {
    const mockFetch = async (url: string) => {
      if (url.includes('/gists?')) {
        return new Response(
          JSON.stringify([
            {
              id: 'gist-abc',
              files: {
                [GIST_BACKUP_FILENAME]: {
                  filename: GIST_BACKUP_FILENAME,
                  truncated: true,
                  content: '{"partial'
                }
              }
            }
          ]),
          { status: 200 }
        );
      }
      if (url.endsWith('/gists/gist-abc')) {
        return new Response(
          JSON.stringify({
            id: 'gist-abc',
            files: {
              [GIST_BACKUP_FILENAME]: {
                filename: GIST_BACKUP_FILENAME,
                truncated: false,
                content: '{"version":1,"retros":[{"company":"TCS","question":"Q1","rating":5,"tags":[]}]}'
              }
            }
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const res = await loadBackupFromGist({
      token: 'ghp_test_token',
      fetchImpl: mockFetch as typeof fetch
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.gistId, 'gist-abc');
    assert.ok(res.backupJson?.includes('"company":"TCS"'));
  });

  it('returns clear error on 401 unauthorized or when no backup Gist exists [NF-006]', async () => {
    const unauthorized = await loadBackupFromGist({
      token: 'bad_token',
      fetchImpl: (async () => new Response('Bad credentials', { status: 401 })) as typeof fetch
    });
    assert.strictEqual(unauthorized.ok, false);
    assert.ok(unauthorized.error?.includes('401') || unauthorized.error?.toLowerCase().includes('token'));

    const empty = await loadBackupFromGist({
      token: 'good_token',
      fetchImpl: (async () => new Response(JSON.stringify([]), { status: 200 })) as typeof fetch
    });
    assert.strictEqual(empty.ok, false);
    assert.ok(empty.error?.toLowerCase().includes('no cloud backup'));
  });
});
