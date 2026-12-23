import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENT, DEFAULT_LOCALE, LOCALES, SITE } from '../site/content.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = resolve(root, 'site');
const outDir = resolve(root, 'site-dist');
const appDist = resolve(root, 'dist');
const template = await readFile(resolve(siteDir, 'template.html'), 'utf8');
const downloadTemplate = await readFile(resolve(siteDir, 'download.html'), 'utf8');
const appVersion = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8')).version;

const icons = {
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4.2-1 9.6-9.6a2.1 2.1 0 0 0-3-3L5.2 16 4 20Z"/><path d="M13.5 6.5l4 4"/></svg>',
  geometry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19L19 4l1 15H4Z"/><path d="M9 14h3v-3"/></svg>',
  class: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="9" r="1" fill="currentColor"/><circle cx="9" cy="15" r="1" fill="currentColor"/><circle cx="15" cy="15" r="1" fill="currentColor"/></svg>',
  ocr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h7l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2.5"/><path d="M8 21h8M12 17v4"/></svg>',
  saves: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z"/><path d="M8.5 13.5l2.3 2.3 4.7-4.8"/></svg>',
  web: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/></svg>',
  windows: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>',
  linux: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>',
  macos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20M9 19l1-3h4l1 3"/></svg>',
  tech: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/></svg>',
};

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function flatten(value, prefix = '', out = {}) {
  if (typeof value === 'string') {
    out[prefix] = escapeHtml(value);
    return out;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  }
  return out;
}

function renderLanguageLinks(locale, prefix, subpath = '') {
  return LOCALES.map((item) => {
    const base = item.code === DEFAULT_LOCALE ? prefix : `${prefix}${item.path}`;
    const href = `${base}${subpath}`;
    const current = item.code === locale.code ? ' aria-current="page"' : '';
    return `<a href="${href}" hreflang="${item.code}" lang="${item.code}" title="${escapeHtml(item.label)}"${current}>${item.short}</a>`;
  }).join('\n            ');
}

function renderFeatures(content) {
  return content.features.items
    .map(
      (item) => `<article class="feature-card">
              <div class="card-icon" aria-hidden="true">${icons[item.icon] ?? ''}</div>
              <h3>${escapeHtml(item.title)}</h3>
              <p>${escapeHtml(item.text)}</p>
            </article>`,
    )
    .join('\n            ');
}

function renderDownloads(content, prefix, downloadHref) {
  const platforms = [
    { key: 'web', icon: 'web', href: `${prefix}app/`, external: false },
    { key: 'windows', icon: 'windows', href: `${downloadHref}#windows`, external: false },
    { key: 'linux', icon: 'linux', href: `${downloadHref}#linux`, external: false },
    { key: 'macos', icon: 'macos', href: `${downloadHref}#macos`, external: false },
  ];

  return platforms
    .map(({ key, icon, href, external }) => {
      const item = content.download[key];
      const externalAttrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<article class="download-card" data-platform="${key}">
              <div class="card-icon" aria-hidden="true">${icons[icon] ?? ''}</div>
              <h3>${escapeHtml(item.title)}</h3>
              <p>${escapeHtml(item.text)}</p>
              <p class="card-meta">${escapeHtml(item.meta)}</p>
              <a class="button small ${key === 'web' ? 'primary' : 'secondary'}" href="${href}" data-platform-link="${key}"${externalAttrs}>${escapeHtml(item.cta)}</a>
            </article>`;
    })
    .join('\n            ');
}

function renderPlatforms(content) {
  const platforms = [
    { key: 'windows', icon: 'windows' },
    { key: 'linux', icon: 'linux' },
    { key: 'macos', icon: 'macos' },
  ];
  const labels = content.downloadPage;

  return platforms
    .map(({ key, icon }) => {
      const item = content.download[key];
      return `<article class="download-card download-platform" id="${key}" data-platform-card="${key}">
                <div class="platform-head">
                  <div class="card-icon" aria-hidden="true">${icons[icon] ?? ''}</div>
                  <div>
                    <h2>${escapeHtml(item.title)}</h2>
                    <p>${escapeHtml(item.text)}</p>
                    <p class="card-meta">${escapeHtml(item.meta)}</p>
                  </div>
                </div>
                <div
                  class="asset-list"
                  data-platform-assets="${key}"
                  data-loading-label="${escapeHtml(labels.loading)}"
                  data-empty-label="${escapeHtml(labels.noAssets)}"
                >
                  <p class="asset-placeholder">${escapeHtml(labels.loading)}</p>
                </div>
                <a class="button secondary small" href="${SITE.releases}" target="_blank" rel="noopener noreferrer">
                  ${escapeHtml(labels.fallback)}
                </a>
              </article>`;
    })
    .join('\n            ');
}

function renderJsonLd(content) {
  const payload = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Limee',
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web, Windows, Linux, macOS',
    softwareVersion: appVersion,
    license: 'https://www.gnu.org/licenses/agpl-3.0.html',
    description: content.meta.description,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    author: { '@type': 'Organization', name: 'Romaruss' },
    sameAs: [SITE.github, SITE.sponsor],
  };
  return JSON.stringify(payload).replaceAll('<', '\\u003c');
}

function fillTemplate(source, vars) {
  const missing = new Set();
  const html = source.replace(/\{\{([\w.]+)\}\}/g, (_match, key) => {
    if (key in vars) return vars[key];
    missing.add(key);
    return '';
  });
  if (missing.size) {
    throw new Error(`Missing site translations: ${[...missing].join(', ')}`);
  }
  return html;
}

function renderPage(content, locale) {
  const prefix = locale.code === DEFAULT_LOCALE ? './' : '../';
  const downloadHref = './download/';
  const vars = flatten(content);
  Object.assign(vars, {
    lang: locale.code,
    root: prefix,
    home: './',
    downloadHref,
    github: SITE.github,
    releases: SITE.releases,
    license: SITE.license,
    sponsor: SITE.sponsor,
    heroBadges: content.hero.badges
      .map((badge) => `<li>${escapeHtml(badge)}</li>`)
      .join('\n              '),
    featuresHtml: renderFeatures(content),
    downloadsHtml: renderDownloads(content, prefix, downloadHref),
    languageLinks: renderLanguageLinks(locale, prefix),
    iconTech: icons.tech,
    jsonLd: renderJsonLd(content),
  });
  return fillTemplate(template, vars);
}

function renderDownloadPage(content, locale) {
  const root = '../../';
  const vars = flatten(content);
  Object.assign(vars, {
    lang: locale.code,
    root,
    home: '../',
    downloadHref: './',
    github: SITE.github,
    releases: SITE.releases,
    license: SITE.license,
    sponsor: SITE.sponsor,
    languageLinks: renderLanguageLinks(locale, root, 'download/'),
    platformsHtml: renderPlatforms(content),
    iconWeb: icons.web,
    jsonLd: renderJsonLd(content),
  });
  return fillTemplate(downloadTemplate, vars);
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await cp(resolve(siteDir, 'assets'), resolve(outDir, 'assets'), { recursive: true });
await cp(resolve(siteDir, 'styles.css'), resolve(outDir, 'styles.css'));
await cp(resolve(siteDir, 'app.js'), resolve(outDir, 'app.js'));

if (existsSync(appDist)) {
  await cp(appDist, resolve(outDir, 'app'), { recursive: true });
} else {
  console.warn('dist/ not found: site built without the online whiteboard at /app/.');
}

for (const locale of LOCALES) {
  const content = CONTENT[locale.code];
  if (!content) throw new Error(`Missing content for locale ${locale.code}`);
  const targetDir = locale.code === DEFAULT_LOCALE ? outDir : resolve(outDir, locale.code);
  const downloadDir = resolve(targetDir, 'download');
  await mkdir(downloadDir, { recursive: true });
  await writeFile(resolve(targetDir, 'index.html'), renderPage(content, locale));
  await writeFile(resolve(downloadDir, 'index.html'), renderDownloadPage(content, locale));
  console.log(`Built ${locale.code} -> ${targetDir}`);
}
