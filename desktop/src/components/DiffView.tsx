import { useEffect, useState } from 'react';
import { GitCompare } from 'lucide-react';
import { diffSnapshots } from '../api/bridge';
import type { DesktopDiff, DesktopRobot } from '../api/types';

interface Props {
  dbPath: string;
  robot: DesktopRobot;
}

export function DiffView({ dbPath, robot }: Props) {
  const versions = robot.versions;
  const latest = versions[versions.length - 1]?.id ?? 0;
  const previous = versions.length >= 2 ? versions[versions.length - 2].id : latest;

  const [fromId, setFromId] = useState<number>(previous);
  const [toId, setToId] = useState<number>(latest);
  const [diff, setDiff] = useState<DesktopDiff | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const nextLatest = versions[versions.length - 1]?.id ?? 0;
    const nextPrev = versions.length >= 2 ? versions[versions.length - 2].id : nextLatest;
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
        <div className="max-w-md text-center space-y-2 p-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
          <GitCompare className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
          <div className="text-sm font-medium text-[var(--text-primary)]">
            Solo existe 1 snapshot de {robot.name}
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Cuando Rocketbot Studio guarda cambios, inserta filas nuevas en <code className="font-mono-code">bots</code>.
            Aqui podras comparar cualquier par de versiones emparejadas por UUID de nodo.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span>Desde</span>
          <select
            value={fromId}
            onChange={(e) => setFromId(Number(e.target.value))}
            className="px-2 py-1 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-code text-xs"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.id} ({v.created_at} · {v.nodes} nodos)
              </option>
            ))}
          </select>
        </label>

        <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span>Hasta</span>
          <select
            value={toId}
            onChange={(e) => setToId(Number(e.target.value))}
            className="px-2 py-1 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-code text-xs"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.id} ({v.created_at} · {v.nodes} nodos)
              </option>
            ))}
          </select>
        </label>

        {diff && (
          <span className="text-xs font-mono-code px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
            {diff.summary}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {loading && <div className="text-xs text-[var(--text-muted)]">Calculando diff...</div>}
        {error && (
          <div className="p-3 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">
            {error}
          </div>
        )}
        {diff && diff.changes.length === 0 && (
          <div className="p-6 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-center text-xs text-[var(--text-muted)]">
            Sin diferencias estructurales entre v{fromId} y v{toId}.
          </div>
        )}
        {diff &&
          diff.changes.map((c, idx) => {
            const pill =
              c.kind === 'added'
                ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                : c.kind === 'removed'
                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                : 'bg-[var(--warn-soft)] text-[var(--warn)]';
            return (
              <div
                key={`${c.id}-${idx}`}
                className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-2"
              >
                <div className="flex items-center gap-2 text-xs">
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${pill}`}>
                    {c.kind}
                  </span>
                  <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                    [L{c.line}] {c.command}
                  </span>
                  <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                    {c.id.slice(0, 8)}
                  </span>
                </div>
                {c.before !== null && (
                  <pre className="font-mono-code text-[11px] p-2 rounded bg-[var(--danger-soft)]/50 text-[var(--danger)] overflow-x-auto whitespace-pre-wrap">
                    - {c.before}
                  </pre>
                )}
                {c.after !== null && (
                  <pre className="font-mono-code text-[11px] p-2 rounded bg-[var(--ok-soft)]/50 text-[var(--ok)] overflow-x-auto whitespace-pre-wrap">
                    + {c.after}
                  </pre>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}
