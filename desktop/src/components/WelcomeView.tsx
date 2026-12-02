import { Database, FolderOpen, Trash2, ArrowUpRight, Terminal } from 'lucide-react';
import type { DiscoveredDb, RecentDb } from '../api/types';

interface Props {
  readonly recents: RecentDb[];
  readonly discovered: DiscoveredDb[];
  readonly isTauri: boolean;
  readonly onPickFile: () => void;
  readonly onOpenPath: (path: string) => void;
  readonly onRemoveRecent: (path: string) => void;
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
    <div className="h-full overflow-y-auto px-8 py-12">
      <div className="w-full max-w-3xl mx-auto space-y-10">
        <header className="space-y-4 pb-8 border-b border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              rocket_debugger
            </h1>
            <span className="font-mono-code text-xs text-[var(--text-muted)]">
              {isTauri ? 'solo-lectura · escritorio nativo' : 'solo-lectura · servidor local'}
            </span>
          </div>
          <p className="text-sm text-[var(--text-secondary)] max-w-[62ch]">
            Inspecciona cualquier <code className="font-mono-code text-[var(--text-primary)]">robot.db</code> de Rocketbot:
            subrobots inline, errores vivos por snapshot, reglas de lint agrupadas y prompts <code className="font-mono-code text-[var(--text-primary)]">.md</code> redactados.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onPickFile}
              className="btn-press inline-flex items-center gap-2 px-3.5 py-2 rounded bg-[var(--accent-solid)] text-white text-xs font-medium hover:brightness-110 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Abrir archivo .db</span>
            </button>
            <span className="inline-flex items-center gap-1.5 font-mono-code text-xs text-[var(--text-muted)]">
              <Terminal className="w-3.5 h-3.5" />
              <span>rocket_debugger mcp · pack · review</span>
            </span>
          </div>
        </header>

        {recents.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Abiertos recientemente
            </h2>
            <div className="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {recents.map((item) => (
                <div
                  key={item.path}
                  className="group flex items-center justify-between gap-3 py-2.5 px-2 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenPath(item.path)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] font-mono-code text-[var(--text-muted)] truncate">
                        {item.path}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono-code text-xs tabular-nums">
                      <span className="text-[var(--text-secondary)]">{item.robots} robots</span>
                      {item.live_errors > 0 && (
                        <span className="text-[var(--danger)] font-medium">
                          {item.live_errors} vivos
                        </span>
                      )}
                      {item.actionable > 0 && (
                        <span className="text-[var(--warn)]">
                          {item.actionable} alertas
                        </span>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRecent(item.path)}
                    title="Quitar de recientes"
                    className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {discovered.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Bases detectadas en este entorno
            </h2>
            <div className="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {discovered.map((db) => (
                <button
                  key={db.path}
                  type="button"
                  onClick={() => onOpenPath(db.path)}
                  className="w-full flex items-center justify-between gap-3 py-2.5 px-2 hover:bg-[var(--bg-hover)] text-left cursor-pointer transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {db.label}
                    </div>
                    <div className="text-[11px] font-mono-code text-[var(--text-muted)] truncate">
                      {db.path}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--accent)] shrink-0">
                    <span>Abrir</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
