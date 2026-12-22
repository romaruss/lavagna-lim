const header = document.querySelector('.site-header');
const toggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('#site-nav');

function closeMenu() {
  if (!toggle || !nav) return;
  toggle.setAttribute('aria-expanded', 'false');
  nav.classList.remove('open');
}

if (toggle && nav) {
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    nav.classList.toggle('open', !open);
  });

  nav.addEventListener('click', (event) => {
    if (event.target instanceof HTMLAnchorElement) closeMenu();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenu();
  });

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Node) || !header) return;
    if (!header.contains(event.target)) closeMenu();
  });
}

const RELEASE_API = 'https://api.github.com/repos/romaruss/limee/releases/latest';

const assetMatchers = {
  windows: [/-setup\.exe$/i, /\.msi$/i, /\.exe$/i],
  linux: [/\.AppImage$/i, /\.deb$/i, /\.rpm$/i, /\.tar\.gz$/i],
  macos: [/\.dmg$/i],
};

function pickAsset(assets, platform) {
  const matchers = assetMatchers[platform];
  if (!matchers) return null;
  for (const matcher of matchers) {
    const asset = assets.find((item) => matcher.test(item.name));
    if (asset) return asset;
  }
  return null;
}

async function enhanceDownloads() {
  const links = [...document.querySelectorAll('[data-platform]')];
  const versionNodes = [...document.querySelectorAll('[data-release-version]')];
  if (!links.length && !versionNodes.length) return;

  try {
    const response = await fetch(RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) return;
    const release = await response.json();
    const assets = Array.isArray(release.assets) ? release.assets : [];

    for (const node of versionNodes) {
      if (release.tag_name) node.textContent = release.tag_name;
    }

    for (const link of links) {
      if (!(link instanceof HTMLAnchorElement)) continue;
      const platform = link.dataset.platform;
      if (!platform || platform === 'web') continue;
      const asset = pickAsset(assets, platform);
      if (asset?.browser_download_url) {
        link.href = asset.browser_download_url;
      } else if (release.html_url) {
        link.href = release.html_url;
      }
    }
  } catch {
    // The static fallback links already point to GitHub Releases.
  }
}

void enhanceDownloads();
