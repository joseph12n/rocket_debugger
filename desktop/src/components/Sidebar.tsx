import { useState } from 'react';
import { FolderOpen, Search, GitBranch } from 'lucide-react';
import type { DesktopProject } from '../api/types';

interface Props {
  readonly project: DesktopProject;
  readonly selectedRobot: string | null;
  readonly onSelectRobot: (name: string) => void;
  readonly onPickDb: () => void;
}

function healthTone(score: number): string {
  if (score >= 80) return 'text-[var(--ok)]';
  if (score >= 50) return 'text-[var(--warn)]';
  return 'text-[var(--danger)]';
}

export function Sidebar({ project, selectedRobot, onSelectRobot, onPickDb }: Props) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const robots = needle
    ? project.robots.filter((r) => r.name.toLowerCase().includes(needle))
    : project.robots;

  return (
    <aside className="h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] select-none">
      <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div
            className="text-xs font-semibold text-[var(--text-primary)] truncate"
            title={project.db_path}
          >
            {project.db_label}
          </div>
          <button
            type="button"
            onClick={onPickDb}
            title="Cambiar archivo .db"
            className="btn-press p-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs font-mono-code tabular-nums">
          <span className={`font-semibold ${healthTone(project.health_score)}`}>
            Salud {project.health_score}%
          </span>
          <span className="text-[var(--border-strong)]">·</span>
          <span className={project.totals.live_errors > 0 ? 'text-[var(--danger)] font-semibold' : 'text-[var(--text-muted)]'}>
            {project.totals.live_errors} vivos
          </span>
          <span className="text-[var(--border-strong)]">·</span>
          <span className={project.totals.actionable > 0 ? 'text-[var(--warn)] font-semibold' : 'text-[var(--text-muted)]'}>
            {project.totals.actionable} acc
          </span>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar robots..."
            className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {robots.map((r) => {
          const active = selectedRobot?.toLowerCase() === r.name.toLowerCase();
          let dotColor = 'bg-[var(--ok)]';
          if (r.live_errors > 0) dotColor = 'bg-[var(--danger)]';
          else if (r.actionable > 0) dotColor = 'bg-[var(--warn)]';

          return (
            <button
              key={r.name}
              type="button"
              onClick={() => onSelectRobot(r.name)}
              className={`w-full text-left px-3 py-2 border-b border-[var(--border-subtle)]/50 transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--bg-selected)] text-[var(--text-primary)]'
                  : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 min-w-0">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                  <span
                    className={`text-xs truncate ${
                      active ? 'font-semibold text-[var(--text-primary)]' : 'font-medium'
                    }`}
                  >
                    {r.name}
                  </span>
                </span>
                <span className="text-[11px] font-mono-code text-[var(--text-muted)] shrink-0">
                  {r.node_count}
                </span>
              </div>

              <div className="flex items-center gap-2.5 mt-1 pl-3.5 text-[11px] font-mono-code">
                {r.live_errors > 0 && (
                  <span className="text-[var(--danger)] font-medium">{r.live_errors} err</span>
                )}
                {r.actionable > 0 && (
                  <span className="text-[var(--warn)]">{r.actionable} acc</span>
                )}
                {r.live_errors === 0 && r.actionable === 0 && (
                  <span className="text-[var(--text-muted)]">limpio</span>
                )}
                {r.subrobots.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    <GitBranch className="w-3 h-3" />
                    {r.subrobots.length}
                  </span>
                )}
              </div>
            </button>
          );
        })}

        {robots.length === 0 && (
          <div className="px-3 py-8 text-center text-xs text-[var(--text-muted)]">
            Sin coincidencias para &ldquo;{query}&rdquo;.
          </div>
        )}
      </div>

      <footer className="px-3 py-2 border-t border-[var(--border-subtle)] text-[11px] font-mono-code text-[var(--text-muted)] flex items-center justify-between">
        <span>{project.totals.robots} robots</span>
        <span>{project.totals.nodes} nodos</span>
      </footer>
    </aside>
  );
}
