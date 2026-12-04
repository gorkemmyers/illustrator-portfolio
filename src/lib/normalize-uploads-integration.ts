import fs from 'node:fs/promises';
import path from 'node:path';
import type { AstroIntegration } from 'astro';
import sharp from 'sharp';

const EXOTIC_RASTER_EXTS = new Set(['.tif', '.tiff', '.bmp']);
const MAX_EDGE = 2400;
const QUALITY = 85;

/**
 * Converts non-web raster uploads (TIFF / TIF / BMP — e.g. 300 MB print scans
 * where browser-side canvas transform fell back to saving the raw file) into
 * cached sRGB WebP proxies in `src/assets/.normalized/` so Astro's `image()`
 * helper can statically optimize them for `<Picture>` and lightbox output
 * without ever shipping huge originals to `dist/`.
 */
export async function normalizeExoticUploads(projectRoot: string): Promise<void> {
  const uploadsDir = path.join(projectRoot, 'src', 'assets', 'uploads');
  const outDir = path.join(projectRoot, 'src', 'assets', '.normalized');

  let entries: string[] = [];
  try {
    entries = await fs.readdir(uploadsDir);
  } catch {
    return;
  }

  const targets = entries.filter((name) => EXOTIC_RASTER_EXTS.has(path.extname(name).toLowerCase()));
  if (targets.length === 0) return;

  await fs.mkdir(outDir, { recursive: true });

  for (const name of targets) {
    const srcPath = path.join(uploadsDir, name);
    const outPath = path.join(outDir, `${name}.webp`);

    const srcStat = await fs.stat(srcPath);
    try {
      const outStat = await fs.stat(outPath);
      if (outStat.mtimeMs >= srcStat.mtimeMs && outStat.size > 0) {
        continue;
      }
    } catch {
      // Proxy does not exist yet
    }

    const pipeline = sharp(srcPath, {
      limitInputPixels: false,
      failOn: 'none',
    }).rotate();

    const meta = await pipeline.metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;

    if (w > MAX_EDGE || h > MAX_EDGE) {
      pipeline.resize({
        width: w >= h ? MAX_EDGE : undefined,
        height: h > w ? MAX_EDGE : undefined,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }

    // Convert CMYK / Adobe RGB / wide-gamut ICC profiles to browser-safe sRGB
    if (meta.space && meta.space !== 'srgb') {
      pipeline.toColorspace('srgb');
    }

    await pipeline.webp({ quality: QUALITY, alphaQuality: 95 }).toFile(outPath);
  }
}

export function normalizeUploadsIntegration(): AstroIntegration {
  let rootDir = process.cwd();
  return {
    name: 'normalize-exotic-uploads',
    hooks: {
      'astro:config:setup': async ({ config }) => {
        rootDir = config.root instanceof URL ? decodeURIComponent(config.root.pathname) : String(config.root);
        await normalizeExoticUploads(rootDir);
      },
      'astro:server:setup': ({ server }) => {
        const uploadsDir = path.join(rootDir, 'src', 'assets', 'uploads');
        server.watcher.on('add', (filePath) => {
          if (
            filePath.startsWith(uploadsDir) &&
            EXOTIC_RASTER_EXTS.has(path.extname(filePath).toLowerCase())
          ) {
            void normalizeExoticUploads(rootDir);
          }
        });
      },
    },
  };
}
