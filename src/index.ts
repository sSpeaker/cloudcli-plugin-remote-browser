/**
 * Remote Browser - a CloudCLI UI tab that embeds the live view of a remote browser
 * (CloakBrowser Manager, KasmVNC, noVNC, Neko, linuxserver/chromium, ...).
 *
 * The agent drives the browser over CDP/MCP; this tab lets a person watch it and take over
 * (captchas, logins, 2FA) without leaving CloudCLI. The viewer URL is stored by the plugin
 * backend (shared by all devices); localStorage is the fallback when the backend is down.
 */
import type { PluginAPI, PluginContext } from './types.js';

const LS_KEY = 'cloudcli-remote-browser:url';

interface State {
  api: PluginAPI;
  url: string;
  unsubscribe: () => void;
}

const states = new WeakMap<HTMLElement, State>();

const ICONS = {
  reload:
    '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/>',
  external:
    '<path d="M14 3h7v7"/><line x1="10" y1="14" x2="21" y2="3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
  fullscreen:
    '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  monitor:
    '<rect x="2" y="3" width="20" height="16" rx="2"/><line x1="2" y1="8" x2="22" y2="8"/><path d="M11 11.5l6 2.2-2.6 1-1 2.6z"/>',
};

function icon(name: keyof typeof ICONS, size = 16): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function palette(theme: PluginContext['theme']): Record<string, string> {
  return theme === 'dark'
    ? { bg: '#0d1117', bar: '#161b22', border: '#30363d', text: '#e6edf3', muted: '#8b949e', hover: '#21262d', accent: '#2f81f7', warnBg: '#3b2300', warnText: '#f0b72f' }
    : { bg: '#ffffff', bar: '#f6f8fa', border: '#d0d7de', text: '#1f2328', muted: '#656d76', hover: '#eaeef2', accent: '#0969da', warnBg: '#fff8c5', warnText: '#7d4e00' };
}

function applyTheme(root: HTMLElement, theme: PluginContext['theme']): void {
  for (const [k, v] of Object.entries(palette(theme))) root.style.setProperty(`--rb-${k}`, v);
}

const CSS = `
.rb-root{display:flex;flex-direction:column;height:100%;min-height:320px;background:var(--rb-bg);color:var(--rb-text);font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.rb-bar{display:flex;align-items:center;gap:6px;padding:6px 8px;background:var(--rb-bar);border-bottom:1px solid var(--rb-border);flex:none}
.rb-host{display:flex;align-items:center;gap:6px;min-width:0;flex:1;color:var(--rb-muted)}
.rb-host span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;min-width:28px;padding:0 6px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--rb-text);cursor:pointer;font:inherit}
.rb-btn:hover{background:var(--rb-hover)}
.rb-btn:focus-visible,.rb-input:focus-visible{outline:2px solid var(--rb-accent);outline-offset:1px}
.rb-btn[aria-pressed="true"]{background:var(--rb-hover);border-color:var(--rb-border)}
.rb-btn.rb-primary{background:var(--rb-accent);color:#fff;padding:0 12px}
.rb-btn.rb-primary:hover{filter:brightness(1.1)}
.rb-btn.rb-ghost{border-color:var(--rb-border);padding:0 12px}
.rb-body{position:relative;flex:1;min-height:0}
.rb-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:var(--rb-bg)}
.rb-panel{position:absolute;inset:0;overflow:auto;padding:24px 16px;background:var(--rb-bg)}
.rb-card{max-width:560px;margin:0 auto}
.rb-card h2{font-size:16px;margin:0 0 4px}
.rb-card p{margin:0 0 12px;color:var(--rb-muted)}
.rb-row{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 4px}
.rb-input{flex:1;min-width:220px;height:32px;padding:0 10px;border:1px solid var(--rb-border);border-radius:6px;background:var(--rb-bg);color:var(--rb-text);font:inherit}
.rb-msg{min-height:16px;margin:0 0 8px;font-size:12px}
.rb-msg.rb-err{color:#f85149}
.rb-warn{margin:0;padding:6px 10px;background:var(--rb-warnBg);color:var(--rb-warnText);border-bottom:1px solid var(--rb-border);font-size:12px;flex:none}
.rb-card ul{margin:0 0 12px;padding-left:18px;color:var(--rb-muted)}
.rb-card li{margin:2px 0}
.rb-card code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.rb-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px;padding-top:48px;color:var(--rb-muted)}
`;

async function loadUrl(api: PluginAPI): Promise<string> {
  try {
    const cfg = (await api.rpc('GET', '/config')) as { url?: string };
    if (typeof cfg?.url === 'string') {
      try { localStorage.setItem(LS_KEY, cfg.url); } catch { /* storage unavailable */ }
      return cfg.url;
    }
  } catch { /* backend not running: fall back to this browser's copy */ }
  try { return localStorage.getItem(LS_KEY) || ''; } catch { return ''; }
}

async function saveUrl(api: PluginAPI, url: string): Promise<string> {
  const cfg = (await api.rpc('PUT', '/config', { url })) as { url?: string; error?: string };
  if (cfg?.error) throw new Error(cfg.error);
  const saved = typeof cfg?.url === 'string' ? cfg.url : url;
  try { localStorage.setItem(LS_KEY, saved); } catch { /* storage unavailable */ }
  return saved;
}

/**
 * The viewer URL with a fresh `_rb` query parameter. Viewers often serve their index page with
 * Last-Modified but no Cache-Control, so the browser may show a heuristically cached (possibly
 * outdated, e.g. a different viewer that used to live at the same address) page without asking the
 * server. A unique URL per load always fetches the current page; its assets keep their own caching.
 */
function freshUrl(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set('_rb', Date.now().toString(36));
    return u.toString();
  } catch {
    return url;
  }
}

function hostLabel(url: string): string {
  try {
    const u = new URL(url);
    return u.host + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return url;
  }
}

function render(container: HTMLElement, settingsOpen = false): void {
  const st = states.get(container);
  if (!st) return;
  const root = container.querySelector<HTMLElement>('.rb-root');
  if (!root) return;
  const { url } = st;
  const showSettings = settingsOpen || !url;
  const mixed = !!url && location.protocol === 'https:' && url.startsWith('http:');

  root.innerHTML = `
    <div class="rb-bar" role="toolbar" aria-label="Remote browser">
      <div class="rb-host" title="${esc(url)}">${icon('monitor')}<span>${url ? esc(hostLabel(url)) : 'Remote browser'}</span></div>
      ${url ? `
      <button class="rb-btn" data-act="reload" title="Reload the viewer" aria-label="Reload">${icon('reload')}</button>
      <button class="rb-btn" data-act="open" title="Open in a new browser tab" aria-label="Open in new tab">${icon('external')}</button>
      <button class="rb-btn" data-act="fullscreen" title="Full screen" aria-label="Full screen">${icon('fullscreen')}</button>` : ''}
      <button class="rb-btn" data-act="settings" title="Settings" aria-label="Settings" aria-pressed="${showSettings}">${icon('settings')}</button>
    </div>
    ${mixed && !showSettings ? '<p class="rb-warn">This page is served over HTTPS but the viewer URL is HTTP: the browser will block it. Use an HTTPS URL.</p>' : ''}
    <div class="rb-body">
      ${url && !showSettings
        ? `<iframe class="rb-frame" src="${esc(freshUrl(url))}" title="Remote browser live view" allow="clipboard-read; clipboard-write; fullscreen; autoplay" referrerpolicy="no-referrer"></iframe>`
        : settingsHtml(url)}
    </div>`;

  root.querySelector('[data-act="reload"]')?.addEventListener('click', () => {
    const f = root.querySelector<HTMLIFrameElement>('.rb-frame');
    if (f) f.src = freshUrl(st.url);
  });
  root.querySelector('[data-act="open"]')?.addEventListener('click', () => {
    window.open(st.url, '_blank', 'noopener');
  });
  root.querySelector('[data-act="fullscreen"]')?.addEventListener('click', () => {
    const body = root.querySelector<HTMLElement>('.rb-body');
    if (document.fullscreenElement) void document.exitFullscreen();
    else void body?.requestFullscreen?.();
  });
  root.querySelector('[data-act="settings"]')?.addEventListener('click', () => {
    if (!st.url) return;
    render(container, !showSettings);
  });

  const form = root.querySelector<HTMLFormElement>('form.rb-form');
  if (form) {
    const input = form.querySelector<HTMLInputElement>('input')!;
    const msg = form.querySelector<HTMLElement>('.rb-msg')!;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.className = 'rb-msg';
      msg.textContent = 'Saving...';
      try {
        st.url = await saveUrl(st.api, input.value);
        render(container, false);
      } catch (err) {
        msg.className = 'rb-msg rb-err';
        msg.textContent = err instanceof Error ? err.message : String(err);
      }
    });
    form.querySelector('[data-act="cancel"]')?.addEventListener('click', () => render(container, false));
    if (!url) input.focus();
  }
}

function settingsHtml(url: string): string {
  return `
    <div class="rb-panel">
      <div class="rb-card">
        ${url ? '' : `<div class="rb-empty">${icon('monitor', 40)}</div>`}
        <h2>${url ? 'Viewer URL' : 'Connect a remote browser'}</h2>
        <p>Paste the address of a web-based live view of the browser your agent drives. It is saved on the server, so all your devices get it.</p>
        <form class="rb-form" novalidate>
          <div class="rb-row">
            <input class="rb-input" type="url" inputmode="url" autocomplete="url" spellcheck="false"
                   placeholder="https://browser.example.com" value="${esc(url)}" aria-label="Viewer URL">
            <button class="rb-btn rb-primary" type="submit">Save</button>
            ${url ? '<button class="rb-btn rb-ghost" type="button" data-act="cancel">Cancel</button>' : ''}
          </div>
          <div class="rb-msg" role="status" aria-live="polite"></div>
        </form>
        <p>Works with anything that renders in a web page, for example:</p>
        <ul>
          <li><b>CloakBrowser Manager</b> - the Manager URL; log in once, then open the profile</li>
          <li><b>KasmVNC</b> / <b>linuxserver/chromium</b> / <b>noVNC</b> - the viewer page</li>
          <li><b>Neko</b>, <b>Selkies</b> and similar WebRTC viewers</li>
        </ul>
        <p>Tips: the viewer must allow being embedded (no <code>X-Frame-Options: DENY</code> or
        restrictive <code>frame-ancestors</code>). Logins inside the frame use cookies, so host the viewer
        on the same site as CloudCLI (e.g. <code>cloudcli.example.com</code> and
        <code>browser.example.com</code>) or browsers may drop them. Use an empty URL to disconnect.</p>
      </div>
    </div>`;
}

export async function mount(container: HTMLElement, api: PluginAPI): Promise<void> {
  container.style.height = '100%';
  container.innerHTML = `<style>${CSS}</style><div class="rb-root"></div>`;
  const root = container.querySelector<HTMLElement>('.rb-root')!;
  applyTheme(root, api.context.theme);

  const state: State = {
    api,
    url: '',
    unsubscribe: api.onContextChange((ctx) => applyTheme(root, ctx.theme)),
  };
  states.set(container, state);
  state.url = await loadUrl(api);
  if (states.get(container) === state) render(container);
}

export function unmount(container: HTMLElement): void {
  const st = states.get(container);
  st?.unsubscribe();
  states.delete(container);
  container.innerHTML = '';
}
