import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {access, readFile, readdir} from 'node:fs/promises';
import {dirname, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsRoot = resolve(repositoryRoot, 'apps/docs');
const pageFiles = await collectMarkdown(docsRoot);

test('every documentation page has one title and appears in navigation', async () => {
  const config = await readFile(resolve(docsRoot, '.vitepress/config.mts'), 'utf8');
  const navigationRoutes = new Set([...config.matchAll(/link:\s*'\/(?!\/)([^']+)'/g)].map((match) => routeToMarkdown(match[1])));

  for (const page of pageFiles) {
    const source = await readFile(resolve(docsRoot, page), 'utf8');
    const headings = [...withoutFencedCode(source).matchAll(/^#\s+.+$/gm)];
    assert.equal(headings.length, page === 'index.md' ? 0 : 1, `${page} must have ${page === 'index.md' ? 'no Markdown H1 because the home layout supplies it' : 'exactly one H1'}`);
    assert.ok(page === 'index.md' || navigationRoutes.has(page), `${page} is not reachable from docs navigation`);
  }
});

test('local documentation links and image assets resolve', async () => {
  for (const page of pageFiles) {
    const absolutePage = resolve(docsRoot, page);
    const source = await readFile(absolutePage, 'utf8');
    const targets = [
      ...[...source.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]),
      ...[...source.matchAll(/<img[^>]+src="([^"]+)"/g)].map((match) => match[1]),
    ];
    for (const rawTarget of targets) {
      const target = rawTarget.split('#')[0];
      if (!target || /^(https?:|mailto:)/.test(target)) continue;
      const resolved = target.startsWith('/')
        ? resolve(docsRoot, routeToMarkdown(target.slice(1)))
        : resolve(dirname(absolutePage), target);
      await assert.doesNotReject(access(resolved), `${page} has a missing local target: ${rawTarget}`);
    }
  }
});

test('CLI reference stays aligned with public help', async () => {
  const help = execFileSync('node', ['scripts/screenbranch.mjs', '--help'], {cwd: repositoryRoot, encoding: 'utf8'});
  const reference = await readFile(resolve(docsRoot, 'reference/cli.md'), 'utf8');
  const helpFlags = new Set([...help.matchAll(/--[a-z][a-z-]*/g)].map((match) => match[0]));
  const optionsSection = reference.split('## Options')[1]?.split('\n## ')[0] ?? '';
  const documentedFlags = new Set([...optionsSection.matchAll(/--[a-z][a-z-]*/g)].map((match) => match[0]));
  assert.deepEqual([...documentedFlags].sort(), [...helpFlags].sort());
});

test('first-minute copy tells people what Screenwalk opened and what to do next', async () => {
  const readme = await readFile(resolve(repositoryRoot, 'README.md'), 'utf8');
  const quickstart = await readFile(resolve(docsRoot, 'guide/quickstart.md'), 'utf8');
  const home = await readFile(resolve(docsRoot, 'index.md'), 'utf8');
  const studio = await readFile(resolve(repositoryRoot, 'apps/studio/src/App.tsx'), 'utf8');
  assert.match(readme, /what the browser opened/);
  assert.match(readme, /N of M screens opened/);
  assert.match(readme, /Copy change brief/);
  assert.match(readme, /What should change\?/);
  assert.match(readme, /Done when/);
  assert.match(quickstart, /N of M screens opened/);
  assert.match(quickstart, /Copy change brief/);
  assert.match(home, /Review the real product as a whole/i);
  assert.match(home, /say what should change and what done means/i);
  assert.match(studio, /screens opened/);
  assert.match(studio, /Copy change brief/);
  assert.doesNotMatch(studio, /A browser opened the real UI\. Click a screen, play a path, then review what still needs proof\./);
});

test('public install docs use the published Screenwalk package', async () => {
  const readme = await readFile(resolve(repositoryRoot, 'README.md'), 'utf8');
  const quickstart = await readFile(resolve(docsRoot, 'guide/quickstart.md'), 'utf8');
  assert.match(readme, /npx screenwalk \/absolute\/path\/to\/app/);
  assert.match(readme, /pnpm dlx screenwalk/);
  assert.match(quickstart, /npx screenwalk --help/);
  assert.doesNotMatch(readme, /not yet published to npm/i);
});

test('agent documentation artifacts cover every page', async () => {
  execFileSync('node', ['scripts/build-docs-artifacts.mjs'], {
    cwd: repositoryRoot,
    env: {...process.env, SCREENWALK_DOCS_ORIGIN: 'https://screenwalk.dev'},
    stdio: 'pipe',
  });
  const index = await readFile(resolve(docsRoot, 'public/llms.txt'), 'utf8');
  const full = await readFile(resolve(docsRoot, 'public/llms-full.txt'), 'utf8');
  const robots = await readFile(resolve(docsRoot, 'public/robots.txt'), 'utf8');

  assert.match(index, /^# Screenwalk\n/m, 'llms.txt must start with an H1');
  assert.match(index, /^> .+/m, 'llms.txt must include a blockquote summary');
  assert.match(index, /^## When to use$/m, 'llms.txt must include a When to use section');
  assert.match(index, /Use Screenwalk when/i, 'llms.txt must explain when to use Screenwalk');
  assert.match(index, /Do not use Screenwalk when/i, 'llms.txt must explain when not to use Screenwalk');

  for (const agent of ['*', 'GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'PerplexityBot']) {
    assert.match(
      robots,
      new RegExp(`User-agent: ${escapeRegex(agent)}\\nAllow: /`),
      `robots.txt must allow ${agent}`,
    );
  }
  assert.match(robots, /^Sitemap: https:\/\/screenwalk\.dev\/sitemap\.xml$/m);

  for (const page of pageFiles) {
    assert.match(index, new RegExp(escapeRegex(`/markdown/${page}`)), `llms.txt omits ${page}`);
    assert.match(full, new RegExp(escapeRegex(`Source: /markdown/${page}`)), `llms-full.txt omits ${page}`);
    await access(resolve(docsRoot, 'public/markdown', page));
  }
});

test('docs middleware negotiates text/markdown, preserves HTML, and returns 404 Markdown for unknown paths', async () => {
  const {default: middleware, prefersMarkdown} = await import('../apps/docs/middleware.js');
  const {MARKDOWN_ROUTES} = await import('../apps/docs/markdown-routes.mjs');

  // Every page has a canonical route mapped in markdown-routes.mjs
  for (const page of pageFiles) {
    const route = page === 'index.md' ? '/' : `/${page.replace(/\.md$/, '')}`;
    assert.equal(MARKDOWN_ROUTES[route], `/markdown/${page}`, `markdown-routes.mjs missing ${route}`);
  }

  // Accept header precedence
  assert.equal(prefersMarkdown('text/markdown'), true);
  assert.equal(prefersMarkdown('text/markdown, text/html;q=0.9'), true);
  assert.equal(prefersMarkdown('text/markdown;q=0.9, */*;q=0.8'), true);
  assert.equal(prefersMarkdown('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'), false);
  assert.equal(prefersMarkdown('text/html, text/markdown;q=0.5'), false);
  assert.equal(prefersMarkdown('text/markdown;q=0, */*;q=0.8'), false);
  assert.equal(prefersMarkdown('*/*'), false);
  assert.equal(prefersMarkdown(null), false);

  // Root / with Accept: text/markdown rewrites to /markdown/index.md with Vary: Accept
  const rootMd = middleware(new Request('https://screenwalk.dev/', {headers: {Accept: 'text/markdown'}}));
  assert.equal(rootMd.status, 200);
  assert.equal(rootMd.headers.get('x-middleware-rewrite'), 'https://screenwalk.dev/markdown/index.md');
  assert.equal(rootMd.headers.get('vary'), 'Accept');
  const rootMdBody = await readFile(resolve(docsRoot, 'public/markdown/index.md'), 'utf8');
  assert.ok(rootMdBody.trim().length > 0, 'rewritten root Markdown body must be non-empty');

  // Guide route with trailing slash also rewrites
  const guideMd = middleware(new Request('https://screenwalk.dev/guide/quickstart/', {headers: {Accept: 'text/markdown, text/html;q=0.8'}}));
  assert.equal(guideMd.headers.get('x-middleware-rewrite'), 'https://screenwalk.dev/markdown/guide/quickstart.md');
  assert.equal(guideMd.headers.get('vary'), 'Accept');

  // Default browser HTML request passes through unchanged with Vary: Accept
  const rootHtml = middleware(new Request('https://screenwalk.dev/', {headers: {Accept: 'text/html,application/xhtml+xml,*/*;q=0.8'}}));
  assert.equal(rootHtml.headers.get('x-middleware-next'), '1');
  assert.equal(rootHtml.headers.get('x-middleware-rewrite'), null);
  assert.equal(rootHtml.headers.get('vary'), 'Accept');

  // Unknown path with Accept: text/markdown returns real 404 Markdown
  const missingMd = middleware(new Request('https://screenwalk.dev/does-not-exist-xyz', {headers: {Accept: 'text/markdown'}}));
  assert.equal(missingMd.status, 404);
  assert.match(missingMd.headers.get('content-type') ?? '', /^text\/markdown\b/i);
  assert.equal(missingMd.headers.get('vary'), 'Accept');
  const missingBody = await missingMd.text();
  assert.match(missingBody, /# 404 Not Found/);
  assert.match(missingBody, /\/does-not-exist-xyz/);

  // HEAD on unknown path with Accept: text/markdown returns 404 with empty body
  const missingHead = middleware(new Request('https://screenwalk.dev/does-not-exist-xyz', {method: 'HEAD', headers: {Accept: 'text/markdown'}}));
  assert.equal(missingHead.status, 404);
  assert.match(missingHead.headers.get('content-type') ?? '', /^text\/markdown\b/i);
  assert.equal(missingHead.headers.get('vary'), 'Accept');
  assert.equal(await missingHead.text(), '');

  // Unknown path with browser HTML Accept passes through to VitePress 404.html
  const missingHtml = middleware(new Request('https://screenwalk.dev/does-not-exist-xyz', {headers: {Accept: 'text/html'}}));
  assert.equal(missingHtml.headers.get('x-middleware-next'), '1');
  assert.equal(missingHtml.headers.get('vary'), 'Accept');
});

test('docs and studio embed SoftwareApplication JSON-LD with publisher Alec Gutman', async () => {
  const docsConfig = await readFile(resolve(docsRoot, '.vitepress/config.mts'), 'utf8');
  assert.match(docsConfig, /application\/ld\+json/);
  assert.match(docsConfig, /SoftwareApplication/);
  assert.match(docsConfig, /Alec Gutman/);
  assert.match(docsConfig, /https:\/\/x\.com\/Chipagosfinest/);

  const studioHtml = await readFile(resolve(repositoryRoot, 'apps/studio/index.html'), 'utf8');
  const jsonLdMatch = studioHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(jsonLdMatch, 'apps/studio/index.html must include JSON-LD script');
  const jsonLd = JSON.parse(jsonLdMatch[1]);
  assert.equal(jsonLd['@type'], 'SoftwareApplication');
  assert.equal(jsonLd.name, 'Screenwalk');
  assert.equal(jsonLd.publisher?.['@type'], 'Person');
  assert.equal(jsonLd.publisher?.name, 'Alec Gutman');
  assert.ok(
    Array.isArray(jsonLd.publisher?.sameAs)
      ? jsonLd.publisher.sameAs.includes('https://x.com/Chipagosfinest')
      : jsonLd.publisher?.sameAs === 'https://x.com/Chipagosfinest',
    'JSON-LD publisher.sameAs must include https://x.com/Chipagosfinest',
  );
});

test('studio raw HTML includes first-paint loading text inside #root', async () => {
  const studioHtml = await readFile(resolve(repositoryRoot, 'apps/studio/index.html'), 'utf8');
  const rootMatch = studioHtml.match(/<div id="root">([\s\S]*?)<\/div>/);
  assert.ok(rootMatch, 'apps/studio/index.html must contain #root');
  assert.match(rootMatch[1], /Loading Screenwalk Studio…/);
});

async function collectMarkdown(root) {
  const files = [];
  for (const entry of await readdir(root, {withFileTypes: true})) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'public') continue;
    const absolute = resolve(root, entry.name);
    if (entry.isDirectory()) {
      for (const nested of await collectMarkdown(absolute)) files.push(`${entry.name}/${nested}`);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(relative(root, absolute));
    }
  }
  return files.sort();
}

function routeToMarkdown(route) {
  if (!route || route === '/') return 'index.md';
  return `${route.replace(/^\//, '').replace(/\/$/, '')}.md`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withoutFencedCode(value) {
  return value.replace(/```[\s\S]*?```/g, '');
}
