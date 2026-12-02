import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import type {
  DesktopDiff,
  DesktopProject,
  DesktopRobot,
  DiscoveredDb,
  McpStatus,
  PromptRequest,
  RecentDb
} from './types';

const RECENT_KEY = 'rocketdebug.recent.v1';
const THEME_KEY = 'rocketdebug.theme.v1';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function apiBase(): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE;
  return (envBase || 'http://127.0.0.1:8765').replace(/\/$/, '');
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    const msg =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed as T;
}

export async function initialDbPath(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>('initial_db_path');
}

export async function discoverDatabases(): Promise<DiscoveredDb[]> {
  if (isTauriRuntime()) {
    return invoke<DiscoveredDb[]>('discover_databases');
  }
  const res = await fetchJson<{ databases: DiscoveredDb[] }>(`${apiBase()}/api/desktop/discover`);
  return res.databases || [];
}

export async function pickDbFile(): Promise<string | null> {
  if (isTauriRuntime()) {
    const selected = await open({
      multiple: false,
      directory: false,
      title: 'Seleccionar base de datos de Rocketbot (.db)',
      filters: [{ name: 'Rocketbot SQLite DB', extensions: ['db'] }]
    });
    return typeof selected === 'string' ? selected : null;
  }
  const entered = window.prompt('Ruta completa al archivo .db de Rocketbot:');
  return entered && entered.trim() ? entered.trim() : null;
}

export async function pickLogsDir(): Promise<string | null> {
  if (isTauriRuntime()) {
    const selected = await open({
      multiple: false,
      directory: true,
      title: 'Seleccionar carpeta de logs'
    });
    return typeof selected === 'string' ? selected : null;
  }
  const entered = window.prompt('Ruta completa a la carpeta de logs:');
  return entered && entered.trim() ? entered.trim() : null;
}

export async function loadProject(dbPath: string, logsDir?: string | null): Promise<DesktopProject> {
  if (isTauriRuntime()) {
    return invoke<DesktopProject>('load_project', {
      dbPath,
      logsDir: logsDir || null
    });
  }
  const q = new URLSearchParams({ db: dbPath });
  if (logsDir) q.set('logs', logsDir);
  return fetchJson<DesktopProject>(`${apiBase()}/api/desktop/project?${q.toString()}`);
}

export async function loadRobot(
  dbPath: string,
  robot: string,
  snapshot?: number | null,
  logsDir?: string | null
): Promise<DesktopRobot> {
  if (isTauriRuntime()) {
    return invoke<DesktopRobot>('load_robot', {
      dbPath,
      robot,
      snapshot: snapshot ?? null,
      logsDir: logsDir || null
    });
  }
  const q = new URLSearchParams({ db: dbPath, robot });
  if (snapshot !== null && snapshot !== undefined) q.set('snapshot', String(snapshot));
  if (logsDir) q.set('logs', logsDir);
  return fetchJson<DesktopRobot>(`${apiBase()}/api/desktop/robot?${q.toString()}`);
}

export async function diffSnapshots(
  dbPath: string,
  robot: string,
  fromId: number,
  toId: number
): Promise<DesktopDiff> {
  if (isTauriRuntime()) {
    return invoke<DesktopDiff>('diff_snapshots', {
      dbPath,
      robot,
      fromId,
      toId
    });
  }
  const q = new URLSearchParams({
    db: dbPath,
    robot,
    from: String(fromId),
    to: String(toId)
  });
  return fetchJson<DesktopDiff>(`${apiBase()}/api/desktop/diff?${q.toString()}`);
}

export async function buildPrompt(dbPath: string, request: PromptRequest): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('build_prompt', { dbPath, request });
  }
  const q = new URLSearchParams({ db: dbPath });
  const res = await fetchJson<{ markdown: string }>(`${apiBase()}/api/desktop/prompt?${q.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request)
  });
  return res.markdown;
}

export async function saveMarkdown(defaultName: string, content: string): Promise<string | null> {
  const cleanName = defaultName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = cleanName.endsWith('.md') ? cleanName : `${cleanName}.md`;
  if (isTauriRuntime()) {
    const dest = await save({
      title: 'Guardar prompt Markdown',
      defaultPath: filename,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    });
    if (!dest) return null;
    await invoke('save_markdown_file', { path: dest, content });
    return dest;
  }
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export async function watchDatabase(dbPath: string, logsDir?: string | null): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('watch_db', { dbPath, logsDir: logsDir || null });
}

export async function listenDatabaseChanged(cb: () => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen('db-changed', () => cb());
}

export async function mcpServerStatus(): Promise<McpStatus> {
  if (!isTauriRuntime()) {
    return { running: true, url: `${apiBase()}/mcp` };
  }
  return invoke<McpStatus>('mcp_server_status');
}

export async function toggleMcpServer(enable: boolean, dbPath: string | null, port = 8765): Promise<McpStatus> {
  if (!isTauriRuntime()) {
    return { running: enable, url: enable ? `${apiBase()}/mcp` : null };
  }
  return invoke<McpStatus>('toggle_mcp_server', { enable, dbPath, port });
}

export function loadRecents(): RecentDb[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function pushRecent(item: RecentDb): RecentDb[] {
  const prev = loadRecents().filter((r) => r.path.toLowerCase() !== item.path.toLowerCase());
  const next = [item, ...prev].slice(0, 12);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    void 0;
  }
  return next;
}

export function removeRecent(path: string): RecentDb[] {
  const next = loadRecents().filter((r) => r.path.toLowerCase() !== path.toLowerCase());
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    void 0;
  }
  return next;
}

export function loadTheme(): 'dark' | 'light' {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveTheme(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    void 0;
  }
  document.documentElement.dataset.theme = theme;
}
