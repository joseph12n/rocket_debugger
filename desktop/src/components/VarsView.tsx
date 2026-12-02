import { useState } from 'react';
import { Lock, Search } from 'lucide-react';
import type { DesktopRobot } from '../api/types';

interface Props {
  robot: DesktopRobot;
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
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar variables..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyUnused((v) => !v)}
          className={`px-2.5 py-1.5 rounded-md text-xs border cursor-pointer ${
            onlyUnused
              ? 'bg-[var(--warn-soft)] border-[var(--warn)] text-[var(--warn)] font-medium'
              : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          Solo sin usar
        </button>
        <span className="text-xs font-mono-code text-[var(--text-muted)]">
          {vars.length} / {robot.vars.length}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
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
                  <td className="py-2 px-3 font-mono-code text-[var(--text-primary)]">
                    <span className="inline-flex items-center gap-1.5">
                      {`{${v.name}}`}
                      {v.redacted && (
                        <span title="Valor redactado automaticamente">
                          <Lock className="w-3 h-3 text-[var(--warn)]" />
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-[var(--text-secondary)]">
                    {v.var_type}
                    {v.category ? ` · ${v.category}` : ''}
                  </td>
                  <td className="py-2 px-3 font-mono-code text-[var(--text-secondary)] max-w-[260px] truncate">
                    {v.value ?? '—'}
                  </td>
                  <td className="py-2 px-3 font-mono-code text-[var(--text-secondary)] max-w-[220px] truncate">
                    {v.default_value ?? '—'}
                  </td>
                  <td className="py-2 px-3">
                    <div className="flex flex-wrap gap-1">
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
                          v.used
                            ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                            : 'bg-[var(--warn-soft)] text-[var(--warn)]'
                        }`}
                      >
                        {v.used ? 'usada' : 'sin usar'}
                      </span>
                      {v.constant && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--danger-soft)] text-[var(--danger)]">
                          CONST
                        </span>
                      )}
                      {v.disabled && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--danger-soft)] text-[var(--danger)]">
                          DISABLED
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {vars.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                    Sin variables coincidentes.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {(robot.contracts_out.length > 0 || robot.contracts_in.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Contrato hacia subrobots ({robot.contracts_out.length})
              </div>
              {robot.contracts_out.map((c, idx) => (
                <div key={`${c.peer}-${idx}`} className="text-xs border-t border-[var(--border-subtle)] pt-2">
                  <div className="font-mono-code font-semibold text-[var(--text-primary)]">
                    -&gt; {c.peer} [L{c.line}]
                  </div>
                  {c.provided.length > 0 && (
                    <div className="text-[11px] text-[var(--ok)]">
                      provistas: {c.provided.join(', ')}
                    </div>
                  )}
                  {c.missing.length > 0 && (
                    <div className="text-[11px] text-[var(--danger)]">
                      faltantes: {c.missing.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Contrato desde invocadores ({robot.contracts_in.length})
              </div>
              {robot.contracts_in.map((c, idx) => (
                <div key={`${c.peer}-${idx}`} className="text-xs border-t border-[var(--border-subtle)] pt-2">
                  <div className="font-mono-code font-semibold text-[var(--text-primary)]">
                    &lt;- {c.peer} [L{c.line}]
                  </div>
                  {c.provided.length > 0 && (
                    <div className="text-[11px] text-[var(--ok)]">
                      recibidas: {c.provided.join(', ')}
                    </div>
                  )}
                  {c.missing.length > 0 && (
                    <div className="text-[11px] text-[var(--danger)]">
                      faltantes: {c.missing.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
