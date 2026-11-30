export const GIST_BACKUP_FILENAME = 'interview-prep-hub-backup.json';

const GITHUB_GISTS_API = 'https://api.github.com/gists';

interface GistFilePayload {
  filename?: string;
  content?: string;
  truncated?: boolean;
}

interface GistRecord {
  id: string;
  files?: Record<string, GistFilePayload>;
}

function buildGithubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

function formatGithubError(status: number): string {
  if (status === 401 || status === 403) {
    return `GitHub rejected the token (HTTP ${status}). Verify your token has Gists read & write access.`;
  }
  return `GitHub Gist API returned HTTP ${status}.`;
}

async function findBackupGist(
  token: string,
  fetchFn: typeof fetch
): Promise<{ ok: boolean; gist?: GistRecord; error?: string }> {
  const res = await fetchFn(`${GITHUB_GISTS_API}?per_page=100`, {
    method: 'GET',
    headers: buildGithubHeaders(token)
  });

  if (!res.ok) {
    return { ok: false, error: formatGithubError(res.status) };
  }

  const gists = (await res.json()) as GistRecord[];
  const found = Array.isArray(gists)
    ? gists.find((g) => Boolean(g?.files?.[GIST_BACKUP_FILENAME]))
    : undefined;
  return { ok: true, gist: found };
}

async function patchGist(
  token: string,
  gistId: string,
  backupJson: string,
  fetchFn: typeof fetch
): Promise<{ ok: boolean; status: number; gistId?: string; error?: string }> {
  const res = await fetchFn(`${GITHUB_GISTS_API}/${encodeURIComponent(gistId)}`, {
    method: 'PATCH',
    headers: buildGithubHeaders(token),
    body: JSON.stringify({
      description: 'Interview Prep Hub — Personal Study & Retro Backup',
      files: {
        [GIST_BACKUP_FILENAME]: { content: backupJson }
      }
    })
  });

  if (!res.ok) {
    return { ok: false, status: res.status, error: formatGithubError(res.status) };
  }
  const updated = (await res.json()) as { id?: string };
  return { ok: true, status: res.status, gistId: updated.id || gistId };
}

/**
 * Saves backup JSON into an auto-discovered (or newly created) secret GitHub Gist.
 */
export async function saveBackupToGist(params: {
  token: string;
  backupJson: string;
  cachedGistId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; gistId?: string; created?: boolean; error?: string }> {
  const token = (params.token || '').trim();
  if (!token) {
    return { ok: false, error: 'Please paste your GitHub Gist token first.' };
  }

  const fetchFn = params.fetchImpl || fetch;

  try {
    if (params.cachedGistId?.trim()) {
      const patched = await patchGist(token, params.cachedGistId.trim(), params.backupJson, fetchFn);
      if (patched.ok) {
        return { ok: true, gistId: patched.gistId, created: false };
      }
      if (patched.status !== 404) {
        return { ok: false, error: patched.error };
      }
    }

    const search = await findBackupGist(token, fetchFn);
    if (!search.ok) return { ok: false, error: search.error };

    if (search.gist?.id) {
      const patched = await patchGist(token, search.gist.id, params.backupJson, fetchFn);
      if (!patched.ok) return { ok: false, error: patched.error };
      return { ok: true, gistId: patched.gistId, created: false };
    }

    const createRes = await fetchFn(GITHUB_GISTS_API, {
      method: 'POST',
      headers: buildGithubHeaders(token),
      body: JSON.stringify({
        description: 'Interview Prep Hub — Personal Study & Retro Backup',
        public: false,
        files: {
          [GIST_BACKUP_FILENAME]: { content: params.backupJson }
        }
      })
    });

    if (!createRes.ok) {
      return { ok: false, error: formatGithubError(createRes.status) };
    }

    const created = (await createRes.json()) as { id?: string };
    return { ok: true, gistId: created.id, created: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Cloud sync failed: ${err.message}` : 'Cloud sync failed.'
    };
  }
}

/**
 * Finds and loads the personal backup JSON from the user's GitHub Gist account.
 */
export async function loadBackupFromGist(params: {
  token: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; gistId?: string; backupJson?: string; error?: string }> {
  const token = (params.token || '').trim();
  if (!token) {
    return { ok: false, error: 'Please paste your GitHub Gist token first.' };
  }

  const fetchFn = params.fetchImpl || fetch;

  try {
    const search = await findBackupGist(token, fetchFn);
    if (!search.ok) return { ok: false, error: search.error };
    if (!search.gist?.id) {
      return { ok: false, error: 'No cloud backup Gist found yet. Click "Save to Cloud" on your primary device first.' };
    }

    let file = search.gist.files?.[GIST_BACKUP_FILENAME];
    if (!file?.content || file.truncated) {
      const fullRes = await fetchFn(`${GITHUB_GISTS_API}/${encodeURIComponent(search.gist.id)}`, {
        method: 'GET',
        headers: buildGithubHeaders(token)
      });
      if (!fullRes.ok) {
        return { ok: false, error: formatGithubError(fullRes.status) };
      }
      const fullGist = (await fullRes.json()) as GistRecord;
      file = fullGist.files?.[GIST_BACKUP_FILENAME];
    }

    if (!file?.content) {
      return { ok: false, error: 'Backup Gist was found, but its file content is empty.' };
    }

    return { ok: true, gistId: search.gist.id, backupJson: file.content };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Cloud load failed: ${err.message}` : 'Cloud load failed.'
    };
  }
}
