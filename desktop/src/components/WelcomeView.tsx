import { Database, FolderOpen, Clock, Trash2, Sparkles, AlertTriangle, Bug } from 'lucide-react';
import type { DiscoveredDb, RecentDb } from '../api/types';

interface Props {
  recents: RecentDb[];
  discovered: DiscoveredDb[];
  isTauri: boolean;
  onPickFile: () => void;
  onOpenPath: (path: string) => void;
  onRemoveRecent: (path: string) => void;
}

export function WelcomeView({
  recents,
  discovered,
  isTauri,
  onPickFile,
  onOpenPath,
  onRemoveRecent
}: Props) {
  return (
    <div className="h-full overflow-y-auto flex items-center justify-center p-8">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-medium px-2.5 py-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
              <Bug className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>rocket_debugger · {isTauri ? 'Desktop nativo (Rust)' : 'Modo Web Dev'}</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Depurador de flujos Rocketbot
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Lectura instantanea en solo-lectura sobre <code className="font-mono-code text-[var(--text-primary)]">robot.db</code>:
              subrobots inline, errores vivos atribuidos, lint modular y prompts <code className="font-mono-code">.md</code> listos para delegar.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onPickFile}
          className="w-full group flex items-center justify-between gap-4 p-5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] hover:border-[var(--accent)] hover:bg-[var(--bg-elevated)] transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-4">
            <div className="w-11 h-11 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Abrir archivo .db...
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                Selecciona el archivo SQLite exacto del proyecto (sin ambiguedad si hay varios .db en la carpeta).
              </div>
            </div>
          </div>
          <span className="text-xs font-medium px-3 py-1.5 rounded-md bg-[var(--accent)] text-white shrink-0">
            Examinar
          </span>
        </button>

        {recents.length > 0 && (
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Clock className="w-3.5 h-3.5" />
              <span>Recientes</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {recents.map((item) => (
                <div
                  key={item.path}
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenPath(item.path)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <Database className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] font-mono-code text-[var(--text-muted)] truncate">
                        {item.path}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                      {item.robots} bots
                    </span>
                    {item.live_errors > 0 && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--danger-soft)] text-[var(--danger)] font-medium">
                        {item.live_errors} vivos
                      </span>
                    )}
                    {item.actionable > 0 && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--warn-soft)] text-[var(--warn)] font-medium inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        {item.actionable}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveRecent(item.path)}
                      title="Quitar de recientes"
                      className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {discovered.length > 0 && (
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Bases detectadas para prueba rapida</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {discovered.map((db) => (
                <button
                  key={db.path}
                  type="button"
                  onClick={() => onOpenPath(db.path)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--bg-hover)] transition-colors text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)]">{db.label}</div>
                    <div className="text-[11px] font-mono-code text-[var(--text-muted)] truncate">
                      {db.path}
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--accent)] font-medium shrink-0">Abrir</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
