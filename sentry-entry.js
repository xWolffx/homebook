// Fonte de sentry.js. Para gerar de novo: npm i @sentry/browser@11.27.0 esbuild && npx esbuild sentry-entry.js --bundle --minify --format=iife --target=es2020 --outfile=sentry.js
import { init, browserTracingIntegration } from '@sentry/browser';
init({
  dsn: 'https://5866fd80c1666bb3ecdca45410b97f3f@o4512600301633536.ingest.us.sentry.io/4512600309235712',
  environment: location.hostname === 'xwolffx.github.io' ? 'producao' : 'teste',
  integrations: [browserTracingIntegration()],
  tracesSampleRate: 0.2,
  sendDefaultPii: false,
  // links do Asaas e links temporários de fotos não vão para o Sentry
  beforeSend(e) { if (e.request?.url) e.request.url = e.request.url.split('?')[0]; return e; },
});
