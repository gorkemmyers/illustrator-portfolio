import { defineCollection, type SchemaContext } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

/**
 * Sveltia CMS v5 saves empty optional fields as "" or null. Normalize cleanly.
 */
const optionalString = z.preprocess(
  (val) => (val === null || val === undefined ? '' : String(val)),
  z.string().optional().default('')
);

const optionalUrl = z.preprocess(
  (val) => (val === null || val === undefined || val === '' ? undefined : val),
  z.url().optional()
);

/**
 * Normalizes Sveltia CMS media paths ("/src/assets/uploads/file.webp") to a
 * content-relative path so Astro's `image()` helper optimizes them at build time.
 * Non-web raster formats (.tif/.tiff/.bmp) are mapped to their build-generated
 * sRGB WebP proxy in `src/assets/.normalized/`.
 */
const EXOTIC_RASTER_RE = /\.(tif|tiff|bmp)$/i;

function normalizeUploadPath(val: unknown, relPrefix: string): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (!trimmed) return '';
  let filename = '';
  if (trimmed.startsWith('/src/assets/uploads/')) {
    filename = trimmed.slice('/src/assets/uploads/'.length);
  } else if (trimmed.startsWith('src/assets/uploads/')) {
    filename = trimmed.slice('src/assets/uploads/'.length);
  } else {
    return trimmed;
  }
  if (EXOTIC_RASTER_RE.test(filename)) {
    const normalizedPrefix = relPrefix.replace(/\/uploads$/, '/.normalized');
    return `${normalizedPrefix}/${filename}.webp`;
  }
  return `${relPrefix}/${filename}`;
}

function requiredCmsImage(image: SchemaContext['image'], relPrefix: string) {
  return z.preprocess((val) => normalizeUploadPath(val, relPrefix), image());
}

function optionalCmsImage(image: SchemaContext['image'], relPrefix: string) {
  return z.preprocess((val) => {
    if (val === '' || val === null || val === undefined) return undefined;
    const normalized = normalizeUploadPath(val, relPrefix);
    return normalized === '' ? undefined : normalized;
  }, image().optional());
}

const linkItemSchema = z.object({
  label: z.string().min(1),
  url: z.url(),
});

const optionalLinks = z.preprocess(
  (val) => (val === null || val === undefined || val === '' ? [] : val),
  z.array(linkItemSchema).optional().default([])
);

const optionalBoolean = (fallback: boolean) =>
  z.preprocess(
    (val) => (val === null || val === undefined || val === '' ? fallback : Boolean(val)),
    z.boolean().default(fallback)
  );

/**
 * Projects collection — src/content/projects/*.md
 * Supports both simple `multiple: true` gallery arrays (strings) and structured
 * `{ image, caption, alt }` objects, plus collapsed `advanced` fields (with full
 * backward compatibility for top-level legacy fields).
 */
const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: ({ image }) => {
    const galleryItem = z.union([
      requiredCmsImage(image, '../../assets/uploads'),
      z.object({
        image: requiredCmsImage(image, '../../assets/uploads'),
        caption: optionalString,
        alt: optionalString,
      }),
    ]);

    return z.object({
      title: z.string().min(1),
      // Set automatically by the CMS when the project is first saved (auto_now: [create])
      createdAt: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? undefined : val),
        z.coerce.date().optional()
      ),
      slug: optionalString,
      category: z.string().min(1),
      year: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
        z.number().int().optional()
      ),
      cover: requiredCmsImage(image, '../../assets/uploads'),
      gallery: z.preprocess(
        (val) => (val === null || val === undefined || val === '' ? [] : val),
        z.array(galleryItem).optional().default([])
      ),
      featured: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? undefined : Boolean(val)),
        z.boolean().optional()
      ),
      draft: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? undefined : Boolean(val)),
        z.boolean().optional()
      ),
      // Collapsed "Gelişmiş (isteğe bağlı)" group in CMS (Sveltia v5 writes `null` if untouched)
      advanced: z.preprocess(
        (val) => (val === null || val === undefined || val === '' ? undefined : val),
        z
          .object({
            year: z.preprocess(
              (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
              z.number().int().optional()
            ),
            client: optionalString,
            links: optionalLinks,
            featured: z.preprocess(
              (val) => (val === '' || val === null || val === undefined ? undefined : Boolean(val)),
              z.boolean().optional()
            ),
            featureLarge: optionalBoolean(false),
            order: z.preprocess(
              (val) => (val === '' || val === null || val === undefined ? 100 : Number(val)),
              z.number().default(100)
            ),
            coverAlt: optionalString,
            galleryCaptions: z.preprocess(
              (val) => (val === null || val === undefined || val === '' ? [] : val),
              z
                .array(
                  z.union([
                    z.string(),
                    z.object({ caption: optionalString }),
                  ])
                )
                .optional()
                .default([])
            ),
            draft: z.preprocess(
              (val) => (val === '' || val === null || val === undefined ? undefined : Boolean(val)),
              z.boolean().optional()
            ),
          })
          .optional()
      ),
      // Backward-compatible top-level optional fields
      client: optionalString,
      coverAlt: optionalString,
      links: optionalLinks,
      featureLarge: optionalBoolean(false),
      order: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
        z.number().optional()
      ),
    });
  },
});

/**
 * Categories collection — src/content/categories/*.md
 */
const categories = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/categories' }),
  schema: z.object({
    name: z.string().min(1),
    slug: optionalString,
    description: optionalString,
    order: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? 10 : Number(val)),
      z.number().default(10)
    ),
    showInMenu: z.boolean().optional().default(true),
    parent: optionalString,
    menuChildren: z
      .array(z.object({ label: z.string().min(1), url: z.string().min(1) }))
      .nullish()
      .transform((v) => v ?? []),
  }),
});

/**
 * News / Transmissions collection — src/content/news/*.md
 */
const news = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/news' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().min(1),
      date: z.coerce.date(),
      cover: optionalCmsImage(image, '../../assets/uploads'),
      coverAlt: optionalString,
      draft: z.boolean().optional().default(false),
    }),
});


/* ------------------------------------------------------------------------- */
/* Page layout options + content blocks (fixed pages and custom pages)        */
/* ------------------------------------------------------------------------- */

/** A select value with a safe fallback (empty / unknown values never break the build). */
function choice<const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) {
  return z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? fallback : String(val)),
    z.enum(values).catch(fallback)
  );
}

const IMAGE_POSITIONS = ['left', 'right', 'top', 'bottom'] as const;
const IMAGE_SIZES = ['small', 'medium', 'large', 'full'] as const;
const TEXT_SIZES = ['small', 'normal', 'large', 'xlarge'] as const;
const TITLE_SIZES = ['hidden', 'small', 'normal', 'large'] as const;
const ALIGN_2 = ['left', 'center'] as const;
const ALIGN_3 = ['left', 'center', 'right'] as const;
const V_ALIGN = ['top', 'center'] as const;

/** Layout of a fixed page's main image + text section. */
function pageLayoutSchema(defaults: { titleSize?: (typeof TITLE_SIZES)[number] } = {}) {
  return z.preprocess(
    (val) => (val === null || val === undefined || val === '' ? {} : val),
    z.object({
      imagePosition: choice(IMAGE_POSITIONS, 'left'),
      imageSize: choice(IMAGE_SIZES, 'medium'),
      textSize: choice(TEXT_SIZES, 'normal'),
      titleSize: choice(TITLE_SIZES, defaults.titleSize ?? 'normal'),
      textAlign: choice(ALIGN_2, 'left'),
      verticalAlign: choice(V_ALIGN, 'top'),
    })
  );
}

const BLOCK_TYPES = ['textImage', 'text', 'image', 'gallery', 'heading', 'spacer', 'button'];

function blocksSchema(image: SchemaContext['image']) {
  const img = optionalCmsImage(image, '../../assets/uploads');
  const block = z.discriminatedUnion('type', [
    z.object({
      type: z.literal('textImage'),
      heading: optionalString,
      text: optionalString,
      image: img,
      caption: optionalString,
      alt: optionalString,
      imagePosition: choice(IMAGE_POSITIONS, 'left'),
      imageSize: choice(IMAGE_SIZES, 'medium'),
      textSize: choice(TEXT_SIZES, 'normal'),
      textAlign: choice(ALIGN_2, 'left'),
      verticalAlign: choice(V_ALIGN, 'top'),
    }),
    z.object({
      type: z.literal('text'),
      heading: optionalString,
      text: optionalString,
      textSize: choice(TEXT_SIZES, 'normal'),
      textAlign: choice(ALIGN_2, 'left'),
      width: choice(['narrow', 'normal', 'wide'] as const, 'normal'),
    }),
    z.object({
      type: z.literal('image'),
      image: img,
      caption: optionalString,
      alt: optionalString,
      size: choice(IMAGE_SIZES, 'large'),
      align: choice(ALIGN_3, 'center'),
    }),
    z.object({
      type: z.literal('gallery'),
      images: z.preprocess(
        (val) => (val === null || val === undefined || val === '' ? [] : val),
        z.array(requiredCmsImage(image, '../../assets/uploads')).default([])
      ),
      columns: choice(['1', '2', '3', '4', '5'] as const, '3'),
      gap: choice(['none', 'thin', 'normal'] as const, 'thin'),
      crop: choice(['natural', 'square'] as const, 'natural'),
    }),
    z.object({
      type: z.literal('heading'),
      text: optionalString,
      size: choice(['small', 'normal', 'large', 'xlarge'] as const, 'normal'),
      align: choice(ALIGN_3, 'left'),
    }),
    z.object({
      type: z.literal('spacer'),
      size: choice(['small', 'medium', 'large'] as const, 'medium'),
      line: optionalBoolean(false),
    }),
    z.object({
      type: z.literal('button'),
      label: optionalString,
      url: optionalString,
      style: choice(['box', 'link'] as const, 'box'),
      align: choice(ALIGN_3, 'left'),
    }),
  ]);
  return z.preprocess(
    (val) =>
      Array.isArray(val)
        ? val.filter((item) => item && typeof item === 'object' && BLOCK_TYPES.includes((item as { type?: string }).type ?? ''))
        : [],
    z.array(block).default([])
  );
}

/**
 * Static editable pages — src/content/pages/{bio,studio,clients,contact}.md
 */
const pages = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/pages' }),
  schema: ({ image }) => {
    const studioImageItem = z.union([
      requiredCmsImage(image, '../../assets/uploads'),
      z.object({
        image: requiredCmsImage(image, '../../assets/uploads'),
        caption: optionalString,
        alt: optionalString,
      }),
    ]);

    return z.object({
      title: z.string().min(1),
      // Layout options + extra content blocks (all pages)
      layout: pageLayoutSchema(),
      blocks: blocksSchema(image),
      // Studio: how many columns the studio photos use
      studioColumns: choice(['1', '2', '3'] as const, '1'),
      // Clients: logo size in the grid
      logoSize: choice(['small', 'medium', 'large'] as const, 'medium'),
      // Bio fields
      portrait: optionalCmsImage(image, '../../assets/uploads'),
      portraitCaption: optionalString,
      portraitAlt: optionalString,
      // Studio fields
      images: z.preprocess(
        (val) => (val === null || val === undefined || val === '' ? [] : val),
        z.array(studioImageItem).optional().default([])
      ),
      // Clients fields
      intro: optionalString,
      clients: z.preprocess(
        (val) => (val === null || val === undefined || val === '' ? [] : val),
        z
          .array(
            z.object({
              name: z.string().min(1),
              logo: optionalCmsImage(image, '../../assets/uploads'),
              url: optionalUrl,
            })
          )
          .optional()
          .default([])
      ),
      // Contact fields
      image: optionalCmsImage(image, '../../assets/uploads'),
      imageCaption: optionalString,
      imageAlt: optionalString,
      email: optionalString,
      emailLabel: optionalString,
      agencyHeading: optionalString,
      agency: z.preprocess(
        (val) => (val === null || val === undefined || val === '' ? undefined : val),
        z
          .object({
            name: optionalString,
            email: optionalString,
            phone: optionalString,
          })
          .optional()
      ),
      socialHeading: optionalString,
      socialLinks: optionalLinks,
    });
  },
});

/**
 * Press list — src/data/press.yml
 */
const press = defineCollection({
  loader: glob({ pattern: 'press.yml', base: './src/data' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().min(1),
      intro: optionalString,
      items: z
        .array(
          z.object({
            outlet: optionalString,
            title: z.string().min(1),
            url: optionalUrl,
            linkLabel: optionalString,
            date: z.coerce.date(),
            image: optionalCmsImage(image, '../assets/uploads'),
            imageAlt: optionalString,
            quote: optionalString,
            description: optionalString,
          })
        )
        .optional()
        .default([]),
    }),
});

/**
 * Split Site Settings — src/data/settings/{genel,menu,sosyal,alt-bilgi,seo,bolumler}.yml
 */
const settings = defineCollection({
  loader: glob({ pattern: '*.yml', base: './src/data/settings' }),
  schema: ({ image }) =>
    z.object({
      // genel.yml
      siteTitle: optionalString,
      tagline: optionalString,
      logo: optionalCmsImage(image, '../../assets/uploads'),
      logoAlt: optionalString,
      favicon: optionalCmsImage(image, '../../assets/uploads'),
      // menu.yml
      navigation: z
        .array(
          z.object({
            label: z.string().min(1),
            url: z.string().min(1),
            children: z
              .array(
                z.object({
                  label: z.string().min(1),
                  url: z.string().min(1),
                })
              )
              .optional()
              .default([]),
          })
        )
        .optional(),
      // sosyal.yml
      socialLinks: z.array(linkItemSchema).optional(),
      // alt-bilgi.yml
      footerText: optionalString,
      // seo.yml
      defaultSeoDescription: optionalString,
      defaultOgImage: optionalCmsImage(image, '../../assets/uploads'),
      notFoundTitle: optionalString,
      notFoundMessage: optionalString,
      notFoundLinkLabel: optionalString,
      // bolumler.yml
      showNews: z.boolean().optional(),
      newsTitle: optionalString,
      newsIntro: optionalString,
      showPress: z.boolean().optional(),
    }),
});

/**
 * Appearance presets — src/data/appearance.yml
 */
const gridSettingsSchema = z.object({
  columns: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? 4 : Number(val)),
    z.number().int().min(2).max(6).default(4)
  ),
  gap: z.enum(['none', 'thin', 'normal', 'wide']).optional().default('none'),
  margin: z.enum(['none', 'narrow', 'wide']).optional().default('none'),
  titles: z.enum(['hover', 'below', 'none']).optional().default('hover'),
  flatBottom: optionalBoolean(true),
  wideSpan: optionalBoolean(true),
  sort: z.enum(['newest', 'manual']).optional().default('newest'),
});

const appearance = defineCollection({
  loader: glob({ pattern: 'appearance.yml', base: './src/data' }),
  schema: z.object({
    home: z.preprocess(
      (val) => (val === null || val === undefined || val === '' ? {} : val),
      gridSettingsSchema
    ),
    category: z.preprocess(
      (val) => (val === null || val === undefined || val === '' ? {} : val),
      z.object({
        useHomeSettings: optionalBoolean(true),
        showDescription: optionalBoolean(true),
        custom: z.preprocess(
          (val) => (val === null || val === undefined || val === '' ? {} : val),
          gridSettingsSchema
        ),
      })
    ),
    project: z.preprocess(
      (val) => (val === null || val === undefined || val === '' ? {} : val),
      z.object({
        galleryLayout: z.enum(['stack', 'two-col', 'masonry']).optional().default('stack'),
        galleryWidth: z.enum(['full', 'wide', 'medium']).optional().default('wide'),
        galleryGap: z.enum(['none', 'thin', 'normal']).optional().default('thin'),
        showPrevNext: optionalBoolean(true),
      })
    ),
    general: z.preprocess(
      (val) => (val === null || val === undefined || val === '' ? {} : val),
      z.object({
        fontTheme: z.enum(['comic', 'classic', 'clean']).optional().default('comic'),
        colorTheme: z.enum(['light', 'dark']).optional().default('light'),
        accentColor: optionalString,
        logoSize: z.enum(['small', 'medium', 'large']).optional().default('medium'),
        menuLayout: z.enum(['beside', 'centered', 'right']).optional().default('beside'),
        motion: z.enum(['off', 'subtle', 'bold']).catch('subtle').optional().default('subtle'),
      })
    ),
    splash: z.preprocess(
      (val) => (val === null || val === undefined || val === '' ? {} : val),
      z.object({
        enabled: z.boolean().optional().default(false),
        text: optionalString,
        subtitle: optionalString,
        enterLabel: optionalString,
        frequency: z.enum(['session', 'always']).catch('session').optional().default('session'),
      })
    ),
  }),
});


/**
 * Custom pages created by the illustrator — src/content/custom-pages/*.md
 * Built from content blocks; routed at /<slug> and optionally shown in the menu.
 */
const customPages = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/custom-pages' }),
  schema: ({ image }) =>
    z.preprocess(
      // The CMS groups menu/title options under `pageOptions`; flatten them
      (val) => {
        if (!val || typeof val !== 'object') return val;
        const { pageOptions, ...rest } = val as Record<string, unknown>;
        return pageOptions && typeof pageOptions === 'object' ? { ...rest, ...pageOptions } : rest;
      },
      z.object({
      title: z.string().min(1),
      slug: optionalString,
      showTitle: optionalBoolean(true),
      titleSize: choice(['small', 'normal', 'large'] as const, 'normal'),
      showInMenu: optionalBoolean(true),
      menuPlacement: choice(['top', 'about'] as const, 'top'),
      menuOrder: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? 100 : Number(val)),
        z.number().catch(100)
      ),
      description: optionalString,
      draft: optionalBoolean(false),
      blocks: blocksSchema(image),
      })
    ),
});

export const collections = {
  projects,
  categories,
  news,
  pages,
  customPages,
  press,
  settings,
  appearance,
};
