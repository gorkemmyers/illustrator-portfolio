import type { ImageMetadata } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';

export type ProjectEntry = CollectionEntry<'projects'>;
export type CategoryEntry = CollectionEntry<'categories'>;
export type NewsEntry = CollectionEntry<'news'>;
export type PageEntry = CollectionEntry<'pages'>;
export type CustomPageEntry = CollectionEntry<'customPages'>;
export type PageBlock = PageEntry['data']['blocks'][number];
export type PressData = CollectionEntry<'press'>['data'];

export interface NavChild {
  label: string;
  url: string;
}

export interface NavItem {
  label: string;
  url: string;
  children: NavChild[];
}

export interface SocialLink {
  label: string;
  url: string;
}

export interface SettingsData {
  siteTitle: string;
  tagline: string;
  logo?: ImageMetadata;
  logoAlt: string;
  favicon?: ImageMetadata;
  navigation: NavItem[];
  socialLinks: SocialLink[];
  footerText: string;
  defaultSeoDescription: string;
  defaultOgImage?: ImageMetadata;
  showNews: boolean;
  newsTitle: string;
  newsIntro: string;
  showPress: boolean;
  notFoundTitle: string;
  notFoundMessage: string;
  notFoundLinkLabel: string;
}

/**
 * Reserved route slugs that a category must never collide with.
 */
export const RESERVED_CATEGORY_SLUGS = new Set([
  'work',
  'about',
  'news',
  'press',
  'admin',
  '404',
  'robots.txt',
  'sitemap',
]);

/**
 * Safely converts Turkish & accented strings into ASCII lowercase URL slugs.
 * Handles ç→c, ş→s, ğ→g, ı→i, İ→i, I→i, ö→o, ü→u cleanly.
 */
export function slugifyTurkish(input: string): string {
  const trMap: Record<string, string> = {
    ç: 'c',
    Ç: 'c',
    ş: 's',
    Ş: 's',
    ğ: 'g',
    Ğ: 'g',
    ı: 'i',
    İ: 'i',
    I: 'i',
    ö: 'o',
    Ö: 'o',
    ü: 'u',
    Ü: 'u',
  };

  return input
    .replace(/[çÇşŞğĞıİIöÖüÜ]/g, (ch) => trMap[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

/**
 * Loads and merges the split YAML files under src/data/settings/*.yml.
 */
export async function getSiteSettings(): Promise<SettingsData> {
  const entries = await getCollection('settings');
  const byId = new Map(entries.map((e) => [e.id, e.data]));

  const genel = byId.get('genel');
  const menu = byId.get('menu');
  const sosyal = byId.get('sosyal');
  const altBilgi = byId.get('alt-bilgi');
  const seo = byId.get('seo');
  const bolumler = byId.get('bolumler');

  return {
    siteTitle: genel?.siteTitle || 'Portfolio',
    tagline: genel?.tagline || '',
    logo: genel?.logo,
    logoAlt: genel?.logoAlt || '',
    favicon: genel?.favicon,
    navigation: menu?.navigation ?? [{ label: 'Work', url: '/', children: [] }],
    socialLinks: sosyal?.socialLinks ?? [],
    footerText: altBilgi?.footerText || '',
    defaultSeoDescription: seo?.defaultSeoDescription || '',
    defaultOgImage: seo?.defaultOgImage,
    showNews: menu?.showNews ?? bolumler?.showNews ?? true,
    newsTitle: menu?.newsTitle || bolumler?.newsTitle || 'News',
    newsIntro: menu?.newsIntro || bolumler?.newsIntro || '',
    showPress: menu?.showPress ?? bolumler?.showPress ?? true,
    notFoundTitle: seo?.notFoundTitle || 'Page Not Found',
    notFoundMessage:
      seo?.notFoundMessage || 'The page you are looking for has moved or does not exist.',
    notFoundLinkLabel: seo?.notFoundLinkLabel || 'Back to Work',
  };
}

export async function getPressData(): Promise<PressData> {
  const entries = await getCollection('press');
  if (!entries.length) {
    return { title: 'Press', intro: '', items: [] };
  }
  const data = entries[0].data;
  return {
    ...data,
    items: [...data.items].sort((a, b) => b.date.getTime() - a.date.getTime()),
  };
}

export function getCategorySlug(category: CategoryEntry): string {
  const raw = (category.data.slug && category.data.slug.trim()) || category.id || category.data.name;
  return slugifyTurkish(raw);
}

/**
 * Returns sorted categories, automatically guarding against reserved route slugs.
 */
export async function getCategories(): Promise<CategoryEntry[]> {
  const entries = await getCollection('categories');
  return entries
    .filter((entry) => {
      const slug = getCategorySlug(entry);
      if (!slug || RESERVED_CATEGORY_SLUGS.has(slug)) {
        console.warn(`[categories] Skipping reserved or empty category slug: "${slug}"`);
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.data.order !== b.data.order) return a.data.order - b.data.order;
      return a.data.name.localeCompare(b.data.name);
    });
}

export function getProjectSlug(project: ProjectEntry): string {
  const raw = (project.data.slug && project.data.slug.trim()) || project.id || project.data.title;
  return slugifyTurkish(raw);
}

export function getProjectOrder(project: ProjectEntry): number {
  if (project.data.advanced?.order !== undefined) return project.data.advanced.order;
  if (project.data.order !== undefined) return project.data.order;
  return 100;
}

export function getProjectYear(project: ProjectEntry): number {
  if (project.data.advanced?.year !== undefined) return project.data.advanced.year;
  if (project.data.year !== undefined) return project.data.year;
  return new Date().getFullYear();
}

export function isProjectFeatured(project: ProjectEntry): boolean {
  if (project.data.advanced?.featured !== undefined) return project.data.advanced.featured;
  if (project.data.featured !== undefined) return project.data.featured;
  return true;
}

export function isProjectDraft(project: ProjectEntry): boolean {
  if (project.data.advanced?.draft !== undefined) return project.data.advanced.draft;
  if (project.data.draft !== undefined) return project.data.draft;
  return false;
}

export function isProjectFeatureLarge(project: ProjectEntry): boolean {
  return Boolean(project.data.advanced?.featureLarge || project.data.featureLarge);
}

export function getProjectClient(project: ProjectEntry): string {
  return project.data.advanced?.client || project.data.client || '';
}

export function getProjectCoverAlt(project: ProjectEntry): string {
  return project.data.advanced?.coverAlt || project.data.coverAlt || project.data.title;
}

export function getProjectLinks(project: ProjectEntry) {
  if (project.data.advanced?.links && project.data.advanced.links.length > 0) {
    return project.data.advanced.links;
  }
  return project.data.links ?? [];
}

export interface NormalizedGallerySlide {
  image: ImageMetadata;
  caption: string;
  alt: string;
}

export function getProjectGallery(project: ProjectEntry): NormalizedGallerySlide[] {
  const captions = (project.data.advanced?.galleryCaptions ?? []).map((item) =>
    typeof item === 'string' ? item : item.caption || ''
  );

  const coverSlide: NormalizedGallerySlide = {
    image: project.data.cover,
    caption: '',
    alt: getProjectCoverAlt(project),
  };

  const items = project.data.gallery ?? [];
  if (items.length === 0) {
    return [coverSlide];
  }

  const gallerySlides: NormalizedGallerySlide[] = items.map((item, idx) => {
    if ('image' in item) {
      return {
        image: item.image,
        caption: item.caption || captions[idx] || '',
        alt: item.alt || item.caption || captions[idx] || `${project.data.title} — ${idx + 1}`,
      };
    }
    const cap = captions[idx] || '';
    return {
      image: item,
      caption: cap,
      alt: cap || `${project.data.title} — ${idx + 1}`,
    };
  });

  // Always show the cover artwork uncropped on the project page and in the lightbox
  // unless the illustrator already included the exact same image inside gallery.
  const coverAlreadyInGallery = gallerySlides.some((s) => s.image.src === project.data.cover.src);
  return coverAlreadyInGallery ? gallerySlides : [coverSlide, ...gallerySlides];
}

/** Upload time of a project: CMS `createdAt`, falling back to 1 Jan of its year. */
export function getProjectCreatedTime(project: ProjectEntry): number {
  const created = project.data.createdAt;
  if (created instanceof Date && !Number.isNaN(created.getTime())) return created.getTime();
  const year = getProjectYear(project);
  return year ? Date.UTC(year, 0, 1) : 0;
}

export function sortProjects(
  projects: ProjectEntry[],
  mode: 'newest' | 'manual' = 'newest'
): ProjectEntry[] {
  return [...projects].sort((a, b) => {
    const orderA = getProjectOrder(a);
    const orderB = getProjectOrder(b);
    const createdA = getProjectCreatedTime(a);
    const createdB = getProjectCreatedTime(b);
    if (mode === 'manual') {
      if (orderA !== orderB) return orderA - orderB;
      if (createdA !== createdB) return createdB - createdA;
      return a.data.title.localeCompare(b.data.title);
    }
    // newest: most recently uploaded first; manual order only breaks exact ties
    if (createdA !== createdB) return createdB - createdA;
    if (orderA !== orderB) return orderA - orderB;
    return a.data.title.localeCompare(b.data.title);
  });
}

export async function getPublishedProjects(
  sortMode: 'newest' | 'manual' = 'newest'
): Promise<ProjectEntry[]> {
  const entries = await getCollection('projects', (entry) => !isProjectDraft(entry));
  return sortProjects(entries, sortMode);
}

export async function getPublishedNews(): Promise<NewsEntry[]> {
  const entries = await getCollection('news', ({ data }) => !data.draft);
  return entries.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

/** URL slug of an illustrator-created page. */
export function getCustomPageSlug(page: CustomPageEntry): string {
  return slugifyTurkish(page.data.slug || page.data.title);
}

/** Published custom pages, sorted by menu order then title. */
export async function getCustomPages(): Promise<CustomPageEntry[]> {
  const entries = await getCollection('customPages', ({ data }) => !data.draft);
  return entries
    .filter((page) => {
      const slug = getCustomPageSlug(page);
      if (!slug || RESERVED_CATEGORY_SLUGS.has(slug)) {
        console.warn(`[custom pages] Skipping reserved or empty page slug: "${slug}"`);
        return false;
      }
      return true;
    })
    .sort((a, b) => a.data.menuOrder - b.data.menuOrder || a.data.title.localeCompare(b.data.title));
}

/**
 * Builds the top navigation:
 * 1. First manual nav item (e.g. "Work" -> "/")
 * 2. All categories with `showInMenu: true`, sorted by order
 * 3. Remaining manual nav items (News, Press, About + dropdown children, etc.)
 * Automatically hides News/Press when disabled in Site Settings and deduplicates URLs.
 */
export function getVisibleNavigation(
  settings: SettingsData,
  categories: CategoryEntry[] = [],
  customPages: CustomPageEntry[] = []
): NavItem[] {
  const isHiddenUrl = (url: string) => {
    const clean = url.trim().toLowerCase().replace(/\/+$/, '');
    if (!settings.showNews && (clean === '/news' || clean.startsWith('/news/'))) {
      return true;
    }
    if (!settings.showPress && (clean === '/press' || clean.startsWith('/press/'))) {
      return true;
    }
    return false;
  };

  const manual = settings.navigation
    .filter((item) => !isHiddenUrl(item.url))
    .map((item) => ({
      ...item,
      children: (item.children ?? []).filter((child) => !isHiddenUrl(child.url)),
    }));

  const parentSlugOf = (cat: CategoryEntry) => {
    const raw = (cat.data.parent || '').trim();
    if (!raw) return '';
    const slug = slugifyTurkish(raw);
    return slug === getCategorySlug(cat) ? '' : slug;
  };
  const menuCategories = categories.filter((cat) => cat.data.showInMenu);
  const topSlugs = new Set(
    menuCategories.filter((cat) => !parentSlugOf(cat)).map((cat) => getCategorySlug(cat))
  );
  const categoryNavItems: NavItem[] = menuCategories
    .filter((cat) => !parentSlugOf(cat) || !topSlugs.has(parentSlugOf(cat)))
    .map((cat) => {
      const slug = getCategorySlug(cat);
      const subCategories = menuCategories
        .filter((sub) => parentSlugOf(sub) === slug)
        .map((sub) => ({ label: sub.data.name, url: `/${getCategorySlug(sub)}` }));
      const extraLinks = (cat.data.menuChildren ?? []).filter((c) => c.label && c.url);
      const children = [...subCategories, ...extraLinks];
      return {
        label: cat.data.name,
        url: `/${slug}`,
        children: children.length > 0 ? [{ label: cat.data.name, url: `/${slug}` }, ...children] : [],
      };
    });

  const categorySlugs = new Set(categories.map((cat) => getCategorySlug(cat)));
  const menuPages = customPages.filter(
    (page) => page.data.showInMenu && !categorySlugs.has(getCustomPageSlug(page))
  );
  const toNav = (page: CustomPageEntry): NavItem => ({
    label: page.data.title,
    url: `/${getCustomPageSlug(page)}`,
    children: [],
  });
  const topPages = menuPages.filter((p) => p.data.menuPlacement === 'top').map(toNav);
  const aboutPages = menuPages.filter((p) => p.data.menuPlacement === 'about').map(toNav);

  // Pages placed "under About" join the About dropdown (or become top-level if there is none)
  const aboutIndex = manual.findIndex((item) => item.url.trim().toLowerCase().startsWith('/about'));
  if (aboutPages.length > 0) {
    if (aboutIndex >= 0) {
      manual[aboutIndex] = {
        ...manual[aboutIndex],
        children: [...(manual[aboutIndex].children ?? []), ...aboutPages],
      };
    } else {
      topPages.push(...aboutPages);
    }
  }

  const combined: NavItem[] = [];
  if (manual.length > 0) {
    combined.push(manual[0], ...categoryNavItems, ...topPages, ...manual.slice(1));
  } else {
    combined.push(...categoryNavItems, ...topPages);
  }

  const seenUrls = new Set<string>();
  return combined.filter((item) => {
    const key = item.url.trim().toLowerCase().replace(/\/+$/, '') || '/';
    if (seenUrls.has(key)) return false;
    seenUrls.add(key);
    return true;
  });
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
