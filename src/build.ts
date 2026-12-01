import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const JOB_BOT_BASE_URL = 'https://vishnu1562.github.io/Job_Bot/';

const BUNDLE_ORDER = [
  'src/core/urlUtils.ts',
  'src/core/questionEngine.ts',
  'src/core/jdMatcher.ts',
  'src/core/storageModel.ts',
  'src/core/bridgeLoader.ts',
  'src/core/geminiClient.ts',
  'src/core/aiClient.ts',
  'src/core/gistSyncClient.ts',
  'src/client/app.ts'
];

function transpileForBrowserBundle(tsSource: string): string {
  const stripped = stripTypeScriptTypes(tsSource, { mode: 'strip' });
  return stripped
    .replace(/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|class\b)/gm, '')
    .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '')
    .trim();
}

/**
 * Builds the complete static Interview Prep Hub site into outputDir (default: docs).
 */
export function buildSite(outputDir: string = path.resolve(ROOT_DIR, 'docs')): {
  indexPath: string;
  jsPath: string;
  cssPath: string;
} {
  const dataOutDir = path.join(outputDir, 'data');
  fs.mkdirSync(dataOutDir, { recursive: true });

  const powerPlatformRaw = fs.readFileSync(path.join(ROOT_DIR, 'src/data/power-platform.json'), 'utf-8');
  const fallbackProfilesRaw = fs.readFileSync(path.join(ROOT_DIR, 'src/data/fallback-profiles.json'), 'utf-8');
  const fallbackJobsRaw = fs.readFileSync(path.join(ROOT_DIR, 'src/data/fallback-jobs.json'), 'utf-8');

  fs.writeFileSync(path.join(dataOutDir, 'power-platform.json'), powerPlatformRaw, 'utf-8');
  fs.writeFileSync(path.join(dataOutDir, 'fallback-profiles.json'), fallbackProfilesRaw, 'utf-8');
  fs.writeFileSync(path.join(dataOutDir, 'fallback-jobs.json'), fallbackJobsRaw, 'utf-8');

  const bundledParts = BUNDLE_ORDER.map((relPath) => {
    const absPath = path.join(ROOT_DIR, relPath);
    const content = fs.readFileSync(absPath, 'utf-8');
    return `// --- ${relPath} ---\n${transpileForBrowserBundle(content)}`;
  });

  const appJs = `(() => {\n'use strict';\n${bundledParts.join('\n\n')}\n})();\n`;

  const bootstrapPayload = {
    jobBotBaseUrl: JOB_BOT_BASE_URL,
    fallbackProfiles: JSON.parse(fallbackProfilesRaw),
    fallbackJobs: JSON.parse(fallbackJobsRaw),
    banks: {
      'power-platform': JSON.parse(powerPlatformRaw)
    }
  };
  const safeBootstrapJson = JSON.stringify(bootstrapPayload).replace(/<\//g, '<\\/');

  const templateHtml = fs.readFileSync(path.join(ROOT_DIR, 'src/client/template.html'), 'utf-8');
  const cssContent = fs.readFileSync(path.join(ROOT_DIR, 'src/client/styles.css'), 'utf-8');
  const faviconContent = fs.readFileSync(path.join(ROOT_DIR, 'src/client/favicon.svg'), 'utf-8');
  const manifestContent = fs.readFileSync(path.join(ROOT_DIR, 'src/client/manifest.webmanifest'), 'utf-8');
  const rawSwContent = fs.readFileSync(path.join(ROOT_DIR, 'src/client/sw.js'), 'utf-8');

  const buildHash = crypto
    .createHash('sha256')
    .update(appJs)
    .update(cssContent)
    .update(templateHtml)
    .digest('hex')
    .slice(0, 8);

  const finalHtml = templateHtml
    .replace('{{BOOTSTRAP_JSON}}', safeBootstrapJson)
    .replace('href="styles.css"', `href="styles.css?v=${buildHash}"`)
    .replace('src="app.js"', `src="app.js?v=${buildHash}"`);

  const swContent = rawSwContent
    .replace(/interview-prep-hub-[^'"]+/g, `interview-prep-hub-${buildHash}`)
    .replace("'./styles.css'", `'./styles.css?v=${buildHash}'`)
    .replace("'./app.js'", `'./app.js?v=${buildHash}'`);

  const indexPath = path.join(outputDir, 'index.html');
  const jsPath = path.join(outputDir, 'app.js');
  const cssPath = path.join(outputDir, 'styles.css');

  fs.writeFileSync(indexPath, finalHtml, 'utf-8');
  fs.writeFileSync(jsPath, appJs, 'utf-8');
  fs.writeFileSync(cssPath, cssContent, 'utf-8');
  fs.writeFileSync(path.join(outputDir, 'favicon.svg'), faviconContent, 'utf-8');
  fs.writeFileSync(path.join(outputDir, 'manifest.webmanifest'), manifestContent, 'utf-8');
  fs.writeFileSync(path.join(outputDir, 'sw.js'), swContent, 'utf-8');
  fs.writeFileSync(path.join(outputDir, '.nojekyll'), '', 'utf-8');

  return { indexPath, jsPath, cssPath };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const out = buildSite();
  console.log(`Built Interview Prep Hub static bundle to ${path.dirname(out.indexPath)}`);
}
