import type { LocalImageService } from 'astro';
import sharpService, { type SharpImageServiceConfig } from 'astro/assets/services/sharp';
import sharp from 'sharp';

const MAX_WEB_SIDE = 2400;

/**
 * Custom Astro Sharp image service that silently normalizes any uploaded image:
 * - No pixel limit (`limitInputPixels: false`) so 12,000px scans / giant TIFFs build cleanly
 * - Converts CMYK, Adobe RGB, Display P3, or any embedded ICC profile to sRGB
 * - Caps the longest side at 2400px for web copies
 * - Preserves alpha transparency (PNG/TIFF/WebP with alpha -> WebP/AVIF with alpha)
 */
const normalizingImageService: LocalImageService<SharpImageServiceConfig> = {
  validateOptions: sharpService.validateOptions,
  getURL: sharpService.getURL,
  parseURL: sharpService.parseURL,
  getHTMLAttributes: sharpService.getHTMLAttributes,
  getSrcSet: sharpService.getSrcSet,
  getRemoteSize: sharpService.getRemoteSize,

  async transform(inputBuffer, transformOptions, config, logger) {
    // Pass SVGs straight through untouched
    if (transformOptions.format === 'svg') {
      return sharpService.transform(inputBuffer, transformOptions, config, logger);
    }

    let workingBuffer = inputBuffer;
    const clampedOptions = { ...transformOptions };

    // Enforce 2400px web ceiling on requested dimensions while preserving aspect ratio
    if (clampedOptions.width && clampedOptions.width > MAX_WEB_SIDE) {
      const scale = MAX_WEB_SIDE / clampedOptions.width;
      clampedOptions.width = MAX_WEB_SIDE;
      if (clampedOptions.height) {
        clampedOptions.height = Math.round(clampedOptions.height * scale);
      }
    }
    if (clampedOptions.height && clampedOptions.height > MAX_WEB_SIDE) {
      const scale = MAX_WEB_SIDE / clampedOptions.height;
      clampedOptions.height = MAX_WEB_SIDE;
      if (clampedOptions.width) {
        clampedOptions.width = Math.round(clampedOptions.width * scale);
      }
    }

    try {
      const instance = sharp(inputBuffer, {
        failOn: 'none',
        limitInputPixels: false,
      });
      const meta = await instance.metadata();
      const isSvg = meta.format === 'svg';

      if (!isSvg) {
        const isCmykOrNonSrgb =
          meta.space === 'cmyk' ||
          (meta.space && meta.space !== 'srgb') ||
          Boolean(meta.icc);
        const isOversized =
          (meta.width ?? 0) > MAX_WEB_SIDE || (meta.height ?? 0) > MAX_WEB_SIDE;
        const isTiff = meta.format === 'tiff';

        if (isCmykOrNonSrgb || isOversized || isTiff) {
          let pipeline = sharp(inputBuffer, {
            failOn: 'none',
            limitInputPixels: false,
          }).rotate();

          if (isOversized) {
            pipeline = pipeline.resize({
              width: MAX_WEB_SIDE,
              height: MAX_WEB_SIDE,
              fit: 'inside',
              withoutEnlargement: true,
            });
          }

          // Convert CMYK / Adobe RGB / Display P3 / any ICC profile into standard sRGB
          pipeline = pipeline.toColorspace('srgb');

          // Preserve alpha transparency cleanly in intermediate WebP
          const normalized = await pipeline
            .webp({ quality: 92, alphaQuality: 100 })
            .toBuffer();

          workingBuffer = new Uint8Array(normalized);
        }
      }
    } catch {
      // Fall back gracefully to Astro's standard Sharp service
    }

    const serviceConfig = {
      ...config,
      service: {
        ...config.service,
        config: {
          ...config.service.config,
          limitInputPixels: false,
          webp: { quality: 85, ...config.service.config?.webp },
        },
      },
    };

    return sharpService.transform(workingBuffer, clampedOptions, serviceConfig, logger);
  },
};

export default normalizingImageService;
