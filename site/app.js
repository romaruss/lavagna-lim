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

function pickPlatformAssets(assets, platform) {
  const matchers = assetMatchers[platform];
  if (!matchers) return [];
  const selected = [];
  for (const matcher of matchers) {
    for (const asset of assets) {
      if (!matcher.test(asset.name)) continue;
      if (selected.some((item) => item.name === asset.name)) continue;
      selected.push(asset);
    }
  }
  return selected;
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(document.documentElement.lang || 'it', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function renderAssetList(container, assets) {
  const loadingLabel = container.dataset.loadingLabel || '';
  const emptyLabel = container.dataset.emptyLabel || '';
  container.replaceChildren();

  if (!assets.length) {
    const empty = document.createElement('p');
    empty.className = 'asset-placeholder';
    empty.textContent = emptyLabel || loadingLabel;
    container.appendChild(empty);
    return;
  }

  const list = document.createElement('ul');
  list.className = 'asset-list-items';

  for (const asset of assets) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'asset-link';
    link.href = asset.browser_download_url;
    link.rel = 'noopener noreferrer';

    const name = document.createElement('span');
    name.className = 'asset-name';
    name.textContent = asset.name;

    const size = document.createElement('span');
    size.className = 'asset-size';
    size.textContent = formatSize(asset.size);

    link.append(name, size);
    item.appendChild(link);
    list.appendChild(item);
  }

  container.appendChild(list);
}

async function enhanceRelease() {
  const versionNodes = [...document.querySelectorAll('[data-release-version]')];
  const dateNodes = [...document.querySelectorAll('[data-release-date]')];
  const assetContainers = [...document.querySelectorAll('[data-platform-assets]')];
  if (!versionNodes.length && !dateNodes.length && !assetContainers.length) return;

  const main = document.querySelector('main');
  const errorLabel = main?.dataset.releaseError || '';

  try {
    const response = await fetch(RELEASE_API, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const release = await response.json();
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const published = formatDate(release.published_at || release.created_at);

    for (const node of versionNodes) {
      if (release.tag_name) node.textContent = release.tag_name;
    }
    for (const node of dateNodes) {
      node.textContent = published || release.name || release.tag_name || '';
    }
    for (const container of assetContainers) {
      const platform = container.dataset.platformAssets;
      renderAssetList(container, platform ? pickPlatformAssets(assets, platform) : []);
    }
  } catch {
    for (const node of dateNodes) {
      node.textContent = errorLabel;
    }
    for (const container of assetContainers) {
      const emptyLabel = container.dataset.emptyLabel || '';
      container.replaceChildren();
      const message = document.createElement('p');
      message.className = 'asset-placeholder';
      message.textContent = emptyLabel;
      container.appendChild(message);
    }
  }
}

void enhanceRelease();
