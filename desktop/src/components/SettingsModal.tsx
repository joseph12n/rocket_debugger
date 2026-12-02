import { FolderSearch, Moon, Radio, Sun, X } from 'lucide-react';
import type { McpStatus } from '../api/types';

interface Props {
  open: boolean;
  theme: 'dark' | 'light';
  logsDir: string | null;
  mcpStatus: McpStatus;
  isTauri: boolean;
  onClose: () => void;
  onToggleTheme: () => void;
  onPickLogsDir: () => void;
  onClearLogsDir: () => void;
  onToggleMcp: (enable: boolean) => void;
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
        className="fixed inset-0 bg-black/60 backdrop-blur-[1px] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Ajustes</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-[var(--text-primary)]">Tema visual</div>
              <div className="text-[var(--text-muted)]">Cambia entre oscuro tecnico y claro.</div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {theme === 'dark' ? 'Cambiar a claro' : 'Cambiar a oscuro'}
            </button>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2">
            <div className="font-semibold text-[var(--text-primary)]">Carpeta de logs</div>
            <div className="font-mono-code text-[11px] p-2 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-secondary)] break-all">
              {logsDir || 'Autodeteccion junto al .db'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onPickLogsDir}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
              >
                <FolderSearch className="w-3.5 h-3.5" />
                Elegir carpeta...
              </button>
              {logsDir && (
                <button
                  type="button"
                  onClick={onClearLogsDir}
                  className="px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Restablecer auto
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-4 flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Servidor MCP embebido (loopback)</span>
              </div>
              <div className="text-[var(--text-muted)] mt-0.5">
                {mcpStatus.running && mcpStatus.url
                  ? `Activo en ${mcpStatus.url}`
                  : isTauri
                  ? 'Opcional: expone /mcp en 127.0.0.1:8765 para agentes locales.'
                  : 'En modo Web Dev ya corre a traves de rocketdebug-mcp.'}
              </div>
            </div>
            {isTauri && (
              <button
                type="button"
                onClick={() => onToggleMcp(!mcpStatus.running)}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  mcpStatus.running
                    ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                    : 'bg-[var(--accent)] text-white'
                }`}
              >
                {mcpStatus.running ? 'Detener' : 'Activar'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
