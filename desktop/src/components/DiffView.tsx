import { useEffect, useState } from 'react';
import { GitCompare } from 'lucide-react';
import { diffSnapshots } from '../api/bridge';
import type { DesktopDiff, DesktopRobot } from '../api/types';

interface Props {
  readonly dbPath: string;
  readonly robot: DesktopRobot;
}

export function DiffView({ dbPath, robot }: Props) {
  const versions = robot.versions;
  const latest = versions.at(-1)?.id ?? 0;
  const previous = versions.length >= 2 ? (versions.at(-2)?.id ?? latest) : latest;

  const [fromId, setFromId] = useState<number>(previous);
  const [toId, setToId] = useState<number>(latest);
  const [diff, setDiff] = useState<DesktopDiff | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const nextLatest = versions.at(-1)?.id ?? 0;
    const nextPrev = versions.length >= 2 ? (versions.at(-2)?.id ?? nextLatest) : nextLatest;
    setFromId(nextPrev);
    setToId(nextLatest);
  }, [robot.name, versions]);

  useEffect(() => {
    if (!fromId || !toId || versions.length < 2) {
      setDiff(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    diffSnapshots(dbPath, robot.name, fromId, toId)
      .then((res) => {
        if (active) setDiff(res);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dbPath, robot.name, fromId, toId, versions.length]);

  if (versions.length < 2) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="max-w-md text-center space-y-2">
          <GitCompare className="w-5 h-5 text-[var(--text-muted)] mx-auto" />
          <div className="text-sm font-medium text-[var(--text-primary)]">
            Solo existe 1 snapshot de {robot.name}
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Cuando Rocketbot Studio guarde nuevas versiones en la tabla <code className="font-mono-code">bots</code>,
            podrás comparar cambios línea por línea aquí.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center gap-3 text-xs">
        <label className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
          <span>Desde</span>
          <select
            value={fromId}
            onChange={(e) => setFromId(Number(e.target.value))}
            className="px-2 py-1 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-code"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.id} ({v.created_at})
              </option>
            ))}
          </select>
        </label>

        <label className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
          <span>Hasta</span>
          <select
            value={toId}
            onChange={(e) => setToId(Number(e.target.value))}
            className="px-2 py-1 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-code"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.id} ({v.created_at})
              </option>
            ))}
          </select>
        </label>

        {diff && (
          <span className="font-mono-code text-[var(--text-muted)] ml-auto">{diff.summary}</span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading && (
          <div className="text-xs text-[var(--text-muted)] py-8 text-center">Calculando diff...</div>
        )}
        {error && (
          <div className="p-3 rounded border border-[var(--danger)]/40 bg-[var(--danger-soft)] text-xs text-[var(--danger)]">
            {error}
          </div>
        )}
        {!loading && !error && diff && diff.changes.length === 0 && (
          <div className="text-xs text-[var(--text-muted)] py-8 text-center">
            Sin diferencias estructurales entre v{fromId} y v{toId}.
          </div>
        )}
        {!loading && !error && diff && diff.changes.length > 0 && (
          <div className="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {diff.changes.map((c, idx) => {
              let symbol = '~';
              let tone = 'text-[var(--warn)]';
              if (c.kind === 'added') {
                symbol = '+';
                tone = 'text-[var(--ok)]';
              } else if (c.kind === 'removed') {
                symbol = '-';
                tone = 'text-[var(--danger)]';
              }

              return (
                <div key={`${c.id}-${idx}`} className="py-2.5 px-2 space-y-1.5 text-xs">
                  <div className="flex items-center gap-2.5 font-mono-code">
                    <span className={`font-semibold w-4 text-center ${tone}`}>{symbol}</span>
                    <span className="text-[var(--text-muted)]">L{c.line}</span>
                    <span className="font-medium text-[var(--text-primary)]">{c.command}</span>
                    <span className="text-[11px] text-[var(--text-muted)] ml-auto">
                      {c.id.slice(0, 8)}
                    </span>
                  </div>
                  {c.before && (
                    <div className="ml-6 font-mono-code text-[11px] px-2.5 py-1 rounded bg-[var(--danger-soft)] text-[var(--danger)] break-all">
                      - {c.before}
                    </div>
                  )}
                  {c.after && (
                    <div className="ml-6 font-mono-code text-[11px] px-2.5 py-1 rounded bg-[var(--ok-soft)] text-[var(--ok)] break-all">
                      + {c.after}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
