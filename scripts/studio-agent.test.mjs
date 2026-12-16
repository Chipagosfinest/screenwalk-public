import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const studioRoot = resolve(repositoryRoot, 'apps/studio');
const readPublic = (name) => readFile(resolve(studioRoot, 'public', name), 'utf8');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('studio middleware prefers Markdown only when Accept explicitly asks for it', async () => {
  const {prefersMarkdown} = await import('../apps/studio/middleware.js');
  assert.equal(prefersMarkdown('text/markdown'), true);
  assert.equal(prefersMarkdown('text/markdown, text/html;q=0.9'), true);
  assert.equal(prefersMarkdown('text/markdown;q=0.9, */*;q=0.8'), true);
  assert.equal(prefersMarkdown('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'), false);
  assert.equal(prefersMarkdown('text/html, text/markdown;q=0.5'), false);
  assert.equal(prefersMarkdown('text/markdown;q=0, */*;q=0.8'), false);
  assert.equal(prefersMarkdown('*/*'), false);
  assert.equal(prefersMarkdown('text/*'), false);
  assert.equal(prefersMarkdown(null), false);
});

test('studio middleware rewrites / and /index.html to /index.md with Vary: Accept', async () => {
  const {default: middleware} = await import('../apps/studio/middleware.js');
  for (const path of ['/', '/index.html']) {
    const response = middleware(new Request(`https://screenwalk.app${path}`, {headers: {Accept: 'text/markdown'}}));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-middleware-rewrite'), 'https://screenwalk.app/index.md', path);
    assert.equal(response.headers.get('vary'), 'Accept');
    assert.equal(response.headers.get('content-type'), null, 'rewrite must not override vercel.json Content-Type');
  }
});

test('studio middleware passes HTML and wildcard requests through with Vary: Accept', async () => {
  const {default: middleware} = await import('../apps/studio/middleware.js');
  for (const accept of ['text/html,application/xhtml+xml,*/*;q=0.8', '*/*', 'text/html']) {
    for (const path of ['/', '/does-not-exist-xyz']) {
      const response = middleware(new Request(`https://screenwalk.app${path}`, {headers: {Accept: accept}}));
      assert.equal(response.headers.get('x-middleware-next'), '1');
      assert.equal(response.headers.get('x-middleware-rewrite'), null);
      assert.equal(response.headers.get('vary'), 'Accept');
    }
  }

  const post = middleware(new Request('https://screenwalk.app/', {method: 'POST', headers: {Accept: 'text/markdown'}}));
  assert.equal(post.headers.get('x-middleware-next'), '1');
  assert.equal(post.headers.get('x-middleware-rewrite'), null);
});

test('studio middleware returns Markdown 404 for unknown paths', async () => {
  const {default: middleware} = await import('../apps/studio/middleware.js');
  const missing = middleware(new Request('https://screenwalk.app/does-not-exist-xyz', {headers: {Accept: 'text/markdown'}}));
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(missing.headers.get('vary'), 'Accept');
  assert.equal(missing.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  const body = await missing.text();
  assert.match(body, /^# 404 Not Found$/m);
  assert.match(body, /\/does-not-exist-xyz/);
  assert.match(body, /\(\/llms\.txt\)/);

  const head = middleware(new Request('https://screenwalk.app/does-not-exist-xyz', {method: 'HEAD', headers: {Accept: 'text/markdown'}}));
  assert.equal(head.status, 404);
  assert.match(head.headers.get('content-type') ?? '', /^text\/markdown\b/);
  assert.equal(head.headers.get('vary'), 'Accept');
  assert.equal(await head.text(), '');
});

test('studio middleware matcher skips static agent files and assets', async () => {
  const studio = await import('../apps/studio/middleware.js');
  const root = await import('../middleware.js');
  assert.deepEqual(root.config, studio.config, 'root middleware.js matcher must mirror apps/studio/middleware.js');
  assert.equal(root.default, studio.default);

  const [, pattern] = studio.config.matcher;
  const matcher = new RegExp(`^${pattern}$`);
  for (const path of ['/index.md', '/llms.txt', '/robots.txt', '/sitemap.xml', '/assets/index-abc.js', '/captures/fixture/home.png', '/favicon.ico']) {
    assert.equal(matcher.test(path), false, `${path} must bypass middleware`);
  }
  for (const path of ['/index.html', '/does-not-exist-xyz']) {
    assert.equal(matcher.test(path), true, `${path} must run middleware`);
  }
});

test('studio index.md, llms.txt, robots.txt, and sitemap.xml are agent-ready', async () => {
  const index = await readPublic('index.md');
  assert.match(index, /^# Screenwalk Studio\n/);
  assert.match(index, /^> Map the UI you actually built/m);
  assert.match(index, /npx screenwalk \/absolute\/path\/to\/app --url http:\/\/127\.0\.0\.1:3000/);
  for (const title of ['Actual UI, not route boxes', 'Browser proof, not agent claims', 'Built for the review loop']) {
    assert.match(index, new RegExp(escapeRegex(title)));
  }
  assert.match(index, /https:\/\/screenwalk\.dev\/\)/);
  assert.match(index, /https:\/\/screenwalk\.dev\/guide\/quickstart/);

  const llms = await readPublic('llms.txt');
  assert.match(llms, /^# Screenwalk Studio\n/, 'llms.txt must start with an H1');
  assert.match(llms, /^> .+/m, 'llms.txt must include a blockquote summary');
  assert.match(llms, /^## When to use$/m);
  assert.match(llms, /Use Screenwalk when/i);
  assert.match(llms, /Do not use Screenwalk when/i);
  assert.match(llms, /\(https:\/\/screenwalk\.app\/\)/);
  assert.match(llms, /\(https:\/\/screenwalk\.app\/index\.md\)/);
  assert.match(llms, /\(https:\/\/screenwalk\.dev\/guide\/quickstart\)/);

  const robots = await readPublic('robots.txt');
  for (const agent of ['*', 'GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'PerplexityBot']) {
    assert.match(robots, new RegExp(`User-agent: ${escapeRegex(agent)}\\nAllow: /`), `robots.txt must allow ${agent}`);
  }
  assert.doesNotMatch(robots, /^Disallow:/m);
  assert.match(robots, /^Sitemap: https:\/\/screenwalk\.app\/sitemap\.xml$/m);

  const sitemap = await readPublic('sitemap.xml');
  assert.match(sitemap, /<loc>https:\/\/screenwalk\.app\/<\/loc>/);
});

test('root vercel.json negotiates on Accept and serves /index.md as Markdown', async () => {
  const config = JSON.parse(await readFile(resolve(repositoryRoot, 'vercel.json'), 'utf8'));
  const headersFor = (source) => {
    const rule = config.headers.find((entry) => entry.source === source);
    assert.ok(rule, `vercel.json missing header rule for ${source}`);
    return Object.fromEntries(rule.headers.map(({key, value}) => [key, value]));
  };

  const all = headersFor('/(.*)');
  assert.equal(all.Vary, 'Accept');
  for (const key of ['Content-Security-Policy', 'Referrer-Policy', 'X-Content-Type-Options', 'X-Frame-Options', 'Permissions-Policy']) {
    assert.ok(all[key], `vercel.json lost ${key}`);
  }

  const markdown = headersFor('/index.md');
  assert.equal(markdown['Content-Type'], 'text/markdown; charset=utf-8');
  assert.equal(markdown.Vary, 'Accept');
});
