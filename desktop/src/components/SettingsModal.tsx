import { FolderSearch, Moon, Radio, Sun, Terminal, X } from 'lucide-react';
import type { McpStatus } from '../api/types';

interface Props {
  readonly open: boolean;
  readonly theme: 'dark' | 'light';
  readonly logsDir: string | null;
  readonly mcpStatus: McpStatus;
  readonly isTauri: boolean;
  readonly onClose: () => void;
  readonly onToggleTheme: () => void;
  readonly onPickLogsDir: () => void;
  readonly onClearLogsDir: () => void;
  readonly onToggleMcp: (enable: boolean) => void;
}

export function SettingsModal({
  open,
  theme,
  logsDir,
  mcpStatus,
  isTauri,
  onClose,
  onToggleTheme,
  onPickLogsDir,
  onClearLogsDir,
  onToggleMcp
}: Props) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <button
        type="button"
        aria-label="Cerrar ajustes"
        onClick={onClose}
        className="fixed inset-0 bg-black/55 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="dialog-surface relative z-10 w-full max-w-md rounded-md border border-[var(--border-strong)] bg-[var(--bg-panel)] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Ajustes</h2>
          <button
            type="button"
            onClick={onClose}
            title="Cerrar"
            className="btn-press p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] text-xs">
          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-[var(--text-primary)]">Tema</div>
              <div className="text-[var(--text-muted)] mt-0.5">Carbón oscuro o papel técnico claro.</div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Claro' : 'Oscuro'}</span>
            </button>
          </div>

          <div className="p-4 space-y-2.5">
            <div>
              <div className="font-semibold text-[var(--text-primary)]">Carpeta de logs</div>
              <div className="text-[var(--text-muted)] mt-0.5">
                Por defecto se detecta junto al <code className="font-mono-code">.db</code>.
              </div>
            </div>
            <div className="px-2.5 py-1.5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] font-mono-code text-[11px] text-[var(--text-secondary)] break-all">
              {logsDir || '(autodetección)'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onPickLogsDir}
                className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
              >
                <FolderSearch className="w-3.5 h-3.5" />
                <span>Elegir carpeta</span>
              </button>
              {logsDir && (
                <button
                  type="button"
                  onClick={onClearLogsDir}
                  className="btn-press px-2.5 py-1.5 rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Restaurar auto
                </button>
              )}
            </div>
          </div>

          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Servidor MCP en loopback</span>
                </div>
                <div className="text-[var(--text-muted)] mt-0.5">
                  Expone <code className="font-mono-code">127.0.0.1:8765/mcp</code> en solo-lectura.
                </div>
              </div>
              <button
                type="button"
                disabled={!isTauri}
                onClick={() => onToggleMcp(!mcpStatus.running)}
                className={`btn-press px-3 py-1.5 rounded font-medium cursor-pointer disabled:opacity-50 ${
                  mcpStatus.running
                    ? 'bg-[var(--ok-soft)] text-[var(--ok)] border border-[var(--ok)]/40'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--accent)]'
                }`}
              >
                {mcpStatus.running ? 'Activo' : 'Iniciar'}
              </button>
            </div>
            {mcpStatus.running && mcpStatus.url && (
              <div className="px-2.5 py-1.5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] font-mono-code text-[11px] text-[var(--ok)]">
                {mcpStatus.url}
              </div>
            )}
            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] pt-1">
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono-code">
                stdio: rocket_debugger.exe mcp
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
