// The screenwalk.app Vercel project builds from the repository root (see vercel.json),
// and Vercel only discovers Routing Middleware at the project root. The implementation
// lives in apps/studio/middleware.js; the matcher is repeated here as a literal because
// Vercel reads `config` statically. scripts/studio-agent.test.mjs keeps them in sync.
export {default} from './apps/studio/middleware.js';

export const config = {
  matcher: [
    '/',
    '/((?!index\\.md$|llms\\.txt$|robots\\.txt$|sitemap\\.xml$|assets/|captures/|favicon\\.ico$).*)',
  ],
};
