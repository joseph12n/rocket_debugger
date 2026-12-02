import { useState } from 'react';
import { Lock, Search } from 'lucide-react';
import type { DesktopRobot } from '../api/types';

interface Props {
  readonly robot: DesktopRobot;
}

export function VarsView({ robot }: Props) {
  const [query, setQuery] = useState('');
  const [onlyUnused, setOnlyUnused] = useState(false);

  const needle = query.trim().toLowerCase();
  const vars = robot.vars.filter((v) => {
    if (onlyUnused && v.used) return false;
    if (!needle) return true;
    return `${v.name} ${v.category} ${v.var_type} ${v.value || ''} ${v.default_value || ''}`
      .toLowerCase()
      .includes(needle);
  });

  return (
    <div className="h-full flex flex-col">
      <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar variables..."
            className="w-full pl-8 pr-3 py-1 text-xs rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyUnused((v) => !v)}
          className={`btn-press px-2.5 py-1 rounded text-xs border cursor-pointer ${
            onlyUnused
              ? 'bg-[var(--warn-soft)] border-[var(--warn)] text-[var(--warn)] font-medium'
              : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Solo sin usar
        </button>
        <span className="text-xs font-mono-code text-[var(--text-muted)]">
          {vars.length} / {robot.vars.length}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        <div className="border-y border-[var(--border-subtle)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                <th className="py-2 px-3">Variable</th>
                <th className="py-2 px-3">Tipo / Cat</th>
                <th className="py-2 px-3">Valor (redactado)</th>
                <th className="py-2 px-3">Default</th>
                <th className="py-2 px-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {vars.map((v) => (
                <tr key={v.name} className="hover:bg-[var(--bg-hover)]">
                  <td className="py-2 px-3 font-mono-code font-medium text-[var(--text-primary)]">
                    <span className="inline-flex items-center gap-1.5">
                      {`{${v.name}}`}
                      {v.redacted && (
                        <span title="Valor sensible redactado" className="text-[var(--warn)]">
                          <Lock className="w-3 h-3" />
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-2 px-3 font-mono-code text-[11px] text-[var(--text-secondary)]">
                    {v.var_type || '-'}
                    {v.category ? ` · ${v.category}` : ''}
                  </td>
                  <td className="py-2 px-3 font-mono-code text-[11px] text-[var(--text-primary)] max-w-[260px] truncate">
                    {v.value || <span className="text-[var(--text-muted)]">(vacío)</span>}
                  </td>
                  <td className="py-2 px-3 font-mono-code text-[11px] text-[var(--text-secondary)] max-w-[200px] truncate">
                    {v.default_value || <span className="text-[var(--text-muted)]">-</span>}
                  </td>
                  <td className="py-2 px-3 font-mono-code text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={v.used ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}>
                        {v.used ? 'usada' : 'sin uso'}
                      </span>
                      {v.constant && <span className="text-[var(--text-muted)]">const</span>}
                      {v.disabled && <span className="text-[var(--danger)]">disabled</span>}
                    </div>
                  </td>
                </tr>
              ))}
              {vars.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                    Sin variables coincidentes.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {(robot.contracts_out.length > 0 || robot.contracts_in.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold text-[var(--text-muted)]">
                Contratos hacia subrobots ({robot.contracts_out.length})
              </h3>
              <div className="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                {robot.contracts_out.map((c, i) => (
                  <div key={`${c.peer}-${c.line}-${i}`} className="py-2 space-y-1">
                    <div className="font-mono-code font-medium text-[var(--text-primary)]">
                      [L{c.line}] → {c.peer}
                    </div>
                    {c.provided.length > 0 && (
                      <div className="text-[11px] font-mono-code text-[var(--ok)]">
                        compartidas: {c.provided.join(', ')}
                      </div>
                    )}
                    {c.missing.length > 0 && (
                      <div className="text-[11px] font-mono-code text-[var(--warn)]">
                        faltan en padre: {c.missing.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
                {robot.contracts_out.length === 0 && (
                  <div className="py-3 text-[var(--text-muted)]">Sin llamadas salientes.</div>
                )}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold text-[var(--text-muted)]">
                Invocado por ({robot.contracts_in.length})
              </h3>
              <div className="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                {robot.contracts_in.map((c, i) => (
                  <div key={`${c.peer}-${c.line}-${i}`} className="py-2 space-y-1">
                    <div className="font-mono-code font-medium text-[var(--text-primary)]">
                      {c.peer} [L{c.line}]
                    </div>
                    {c.missing.length > 0 && (
                      <div className="text-[11px] font-mono-code text-[var(--warn)]">
                        sin definir en padre: {c.missing.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
                {robot.contracts_in.length === 0 && (
                  <div className="py-3 text-[var(--text-muted)]">Ningún robot lo invoca.</div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
