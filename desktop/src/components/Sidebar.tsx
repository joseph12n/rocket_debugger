import { useState } from 'react';
import { FolderOpen, Search, GitBranch, Layers } from 'lucide-react';
import type { DesktopProject } from '../api/types';

interface Props {
  project: DesktopProject;
  selectedRobot: string | null;
  onSelectRobot: (name: string) => void;
  onPickDb: () => void;
}

export function Sidebar({ project, selectedRobot, onSelectRobot, onPickDb }: Props) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const robots = needle
    ? project.robots.filter((r) => r.name.toLowerCase().includes(needle))
    : project.robots;

  return (
    <aside className="h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] select-none">
      <div className="p-3 border-b border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
              Proyecto activo
            </div>
            <div
              className="text-xs font-semibold text-[var(--text-primary)] truncate"
              title={project.db_path}
            >
              {project.db_label}
            </div>
          </div>
          <button
            type="button"
            onClick={onPickDb}
            title="Cambiar archivo .db"
            className="p-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-md bg-[var(--bg-elevated)] py-1.5 px-1">
            <div className="text-[10px] text-[var(--text-muted)]">Salud</div>
            <div
              className={`text-xs font-bold font-mono-code ${
                project.health_score >= 80
                  ? 'text-[var(--ok)]'
                  : project.health_score >= 50
                  ? 'text-[var(--warn)]'
                  : 'text-[var(--danger)]'
              }`}
            >
              {project.health_score}%
            </div>
          </div>
          <div className="rounded-md bg-[var(--bg-elevated)] py-1.5 px-1">
            <div className="text-[10px] text-[var(--text-muted)]">Vivos</div>
            <div
              className={`text-xs font-bold font-mono-code ${
                project.totals.live_errors > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              {project.totals.live_errors}
            </div>
          </div>
          <div className="rounded-md bg-[var(--bg-elevated)] py-1.5 px-1">
            <div className="text-[10px] text-[var(--text-muted)]">Alertas</div>
            <div
              className={`text-xs font-bold font-mono-code ${
                project.totals.actionable > 0 ? 'text-[var(--warn)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              {project.totals.actionable}
            </div>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar robots..."
            className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {robots.map((r) => {
          const active = r.name === selectedRobot;
          const dotColor =
            r.live_errors > 0
              ? 'bg-[var(--danger)]'
              : r.actionable > 0
              ? 'bg-[var(--warn)]'
              : 'bg-[var(--ok)]';
          return (
            <button
              key={r.name}
              type="button"
              onClick={() => onSelectRobot(r.name)}
              className={`w-full text-left px-2.5 py-2 rounded-md transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--accent)]/40'
                  : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                <span className="text-xs font-medium text-[var(--text-primary)] truncate flex-1">
                  {r.name}
                </span>
                <span className="text-[10px] font-mono-code text-[var(--text-muted)]">
                  {r.node_count}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-1 pl-4 text-[10px] text-[var(--text-muted)]">
                {r.live_errors > 0 && (
                  <span className="text-[var(--danger)] font-semibold">{r.live_errors} err</span>
                )}
                {r.actionable > 0 && (
                  <span className="text-[var(--warn)] font-medium">{r.actionable} acc</span>
                )}
                {r.subrobots.length > 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    <GitBranch className="w-2.5 h-2.5" />
                    {r.subrobots.length}
                  </span>
                )}
                {r.version_count > 1 && (
                  <span className="inline-flex items-center gap-0.5">
                    <Layers className="w-2.5 h-2.5" />v{r.version_count}
                  </span>
                )}
              </div>
            </button>
          );
        })}
        {robots.length === 0 && (
          <div className="p-4 text-center text-xs text-[var(--text-muted)]">
            Sin robots coincidentes.
          </div>
        )}
      </div>
    </aside>
  );
}
