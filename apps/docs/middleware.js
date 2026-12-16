import { MARKDOWN_ROUTES } from './markdown-routes.mjs';

export const config = {
  matcher: [
    '/',
    '/((?!assets/|markdown/|llms\\.txt$|llms-full\\.txt$|robots\\.txt$|sitemap\\.xml$|screenwalk-mark\\.svg$|social-card\\.jpg$|favicon\\.ico$).*)',
  ],
};

/**
 * Determine whether the incoming Accept header explicitly requests and prefers
 * text/markdown over HTML. Wildcards (*\/* or text/*) never opt into Markdown.
 */
export function prefersMarkdown(acceptHeader) {
  if (!acceptHeader || typeof acceptHeader !== 'string') return false;

  let markdownQ = 0;
  let explicitHtmlQ = -1;
  let textWildcardQ = -1;
  let anyWildcardQ = -1;

  for (const rawPart of acceptHeader.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;

    const [rawType, ...params] = part.split(';');
    const mediaType = rawType.trim().toLowerCase();
    if (!mediaType) continue;

    let q = 1;
    let validQ = true;
    for (const rawParam of params) {
      const [key, value] = rawParam.split('=');
      if (key && key.trim().toLowerCase() === 'q') {
        const parsed = Number.parseFloat((value ?? '').trim());
        if (Number.isNaN(parsed) || parsed < 0 || parsed > 1) {
          validQ = false;
        } else {
          q = parsed;
        }
        break;
      }
    }
    if (!validQ) continue;

    if (mediaType === 'text/markdown' || mediaType === 'text/x-markdown') {
      if (q > markdownQ) markdownQ = q;
    } else if (mediaType === 'text/html' || mediaType === 'application/xhtml+xml') {
      if (q > explicitHtmlQ) explicitHtmlQ = q;
    } else if (mediaType === 'text/*') {
      if (q > textWildcardQ) textWildcardQ = q;
    } else if (mediaType === '*/*') {
      if (q > anyWildcardQ) anyWildcardQ = q;
    }
  }

  if (markdownQ <= 0) return false;

  const htmlQ = explicitHtmlQ >= 0
    ? explicitHtmlQ
    : textWildcardQ >= 0
      ? textWildcardQ
      : anyWildcardQ >= 0
        ? anyWildcardQ
        : 0;

  return markdownQ >= htmlQ;
}

export function normalizeDocRoute(pathname) {
  if (!pathname || pathname === '/' || pathname === '/index' || pathname === '/index.html' || pathname === '/index.md') {
    return '/';
  }
  let normalized = pathname.replace(/\/+$/, '');
  if (normalized.endsWith('/index.html')) {
    normalized = normalized.slice(0, -'/index.html'.length) || '/';
  } else if (normalized.endsWith('.html')) {
    normalized = normalized.slice(0, -'.html'.length) || '/';
  } else if (normalized.endsWith('.md')) {
    normalized = normalized.slice(0, -'.md'.length) || '/';
  }
  return normalized || '/';
}

export function resolveMarkdownTarget(pathname) {
  const route = normalizeDocRoute(pathname);
  return MARKDOWN_ROUTES[route] ?? null;
}

export function renderNotFoundMarkdown(pathname) {
  const safePath = String(pathname || '/').replace(/[\r\n`]+/g, '').slice(0, 200);
  return [
    '# 404 Not Found',
    '',
    `No Screenwalk documentation page exists at \`${safePath}\`.`,
    '',
    '## Where to start',
    '',
    '- [Documentation index](/llms.txt)',
    '- [Screenwalk home](/)',
    '- [Quickstart](/guide/quickstart)',
    '- [CLI reference](/reference/cli)',
    '- [Supported apps and limits](/reference/support)',
    '',
  ].join('\n');
}

export default function middleware(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      headers: {
        'x-middleware-next': '1',
      },
    });
  }

  if (!prefersMarkdown(request.headers.get('accept'))) {
    return new Response(null, {
      headers: {
        'x-middleware-next': '1',
        Vary: 'Accept',
      },
    });
  }

  const url = new URL(request.url);
  const target = resolveMarkdownTarget(url.pathname);

  if (target) {
    return new Response(null, {
      headers: {
        'x-middleware-rewrite': new URL(target, url).toString(),
        Vary: 'Accept',
      },
    });
  }

  return new Response(request.method === 'HEAD' ? null : renderNotFoundMarkdown(url.pathname), {
    status: 404,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      Vary: 'Accept',
      'Cache-Control': 'public, max-age=0, must-revalidate',
    },
  });
}
