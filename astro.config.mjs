import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { normalizeUploadsIntegration } from './src/lib/normalize-uploads-integration';

// =============================================================================
// ACCOUNT-SPECIFIC CONFIGURATION (Update before deploying / handing over)
// 1. Replace `site` below with your live Cloudflare Pages or custom domain URL
//    (include https://, no trailing slash).
//    Also update `public/admin/config.yml` (repo, base_url, site_url).
// =============================================================================
const SITE_URL = 'https://illustrator-portfolio-6f6.pages.dev';

/**
 * Serves public/admin/index.html directly as a pure static file during `astro dev`
 * so the dynamic `[category]` route does not intercept `/admin` and Astro HMR
 * does not reload Sveltia CMS while saving in Local Repository mode.
 */
function serveStaticAdminInDev() {
  return {
    name: 'serve-static-admin-in-dev',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url || '').split('?')[0];
        if (pathname === '/admin' || pathname === '/admin/') {
          const html = fs.readFileSync(path.resolve('public/admin/index.html'), 'utf8');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  site: SITE_URL,
  output: 'static',
  trailingSlash: 'ignore',
  image: {
    service: {
      entrypoint: './src/lib/image-service.ts',
      config: {
        limitInputPixels: false,
        webp: { quality: 85 },
      },
    },
  },
  integrations: [
    normalizeUploadsIntegration(),
    sitemap({
      filter: (page) => !page.includes('/admin') && !page.includes('/404'),
    }),
  ],
  vite: {
    plugins: [serveStaticAdminInDev()],
  },
});
