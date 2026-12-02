import { useMemo, useState } from 'react';
import { ArrowUpRight, FileCode2, ShieldAlert } from 'lucide-react';
import type { DesktopFinding, DesktopProject, RuleGuide } from '../api/types';

interface Props {
  project: DesktopProject;
  selectedRobot: string | null;
  selectedRuleId: string | null;
  onSelectRule: (ruleId: string, scopeRobot?: string) => void;
  onJumpToFlow: (robot: string, line: string) => void;
  onGenerateRulePrompt: (ruleId: string, scopeRobot?: string) => void;
  onGenerateScopePrompt: (scopeRobot?: string) => void;
}

interface RuleGroup {
  ruleId: string;
  severity: string;
  kind: string;
  items: DesktopFinding[];
  robots: string[];
}

const SEV_ORDER: Record<string, number> = { alta: 0, media: 1, baja: 2 };

export function LintView({
  project,
  selectedRobot,
  selectedRuleId,
  onSelectRule,
  onJumpToFlow,
  onGenerateRulePrompt,
  onGenerateScopePrompt
}: Props) {
  const [scope, setScope] = useState<'all' | 'robot'>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'accionable' | 'higiene'>('all');

  const filtered = useMemo(() => {
    return project.findings.filter((f) => {
      if (scope === 'robot' && selectedRobot && f.robot.toLowerCase() !== selectedRobot.toLowerCase()) {
        return false;
      }
      if (kindFilter !== 'all' && f.kind !== kindFilter) return false;
      return true;
    });
  }, [project.findings, scope, selectedRobot, kindFilter]);

  const groups = useMemo<RuleGroup[]>(() => {
    const map = new Map<string, { severity: string; kind: string; items: DesktopFinding[]; robots: Set<string> }>();
    for (const f of filtered) {
      let entry = map.get(f.rule_id);
      if (!entry) {
        entry = { severity: f.severity, kind: f.kind, items: [], robots: new Set() };
        map.set(f.rule_id, entry);
      }
      if ((SEV_ORDER[f.severity] ?? 9) < (SEV_ORDER[entry.severity] ?? 9)) {
        entry.severity = f.severity;
      }
      entry.items.push(f);
      entry.robots.add(f.robot);
    }
    return [...map.entries()]
      .map(([ruleId, g]) => ({
        ruleId,
        severity: g.severity,
        kind: g.kind,
        items: g.items,
        robots: [...g.robots]
      }))
      .sort(
        (a, b) =>
          (a.kind === 'accionable' ? 0 : 1) - (b.kind === 'accionable' ? 0 : 1) ||
          (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9) ||
          b.items.length - a.items.length
      );
  }, [filtered]);

  const activeGroup = groups.find((g) => g.ruleId === selectedRuleId) || groups[0] || null;
  const activeGuide: RuleGuide | null = activeGroup ? project.guides[activeGroup.ruleId] || null : null;
  const scopeRobot = scope === 'robot' && selectedRobot ? selectedRobot : undefined;

  const robotCount = selectedRobot
    ? project.findings.filter((f) => f.robot.toLowerCase() === selectedRobot.toLowerCase()).length
    : 0;

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-[var(--border-subtle)] overflow-hidden">
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-2.5 py-1 text-xs cursor-pointer ${
              scope === 'all'
                ? 'bg-[var(--accent)] text-white font-medium'
                : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            Proyecto ({project.findings.length})
          </button>
          {selectedRobot && (
            <button
              type="button"
              onClick={() => setScope('robot')}
              className={`px-2.5 py-1 text-xs cursor-pointer ${
                scope === 'robot'
                  ? 'bg-[var(--accent)] text-white font-medium'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
              }`}
            >
              Solo {selectedRobot} ({robotCount})
            </button>
          )}
        </div>

        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as 'all' | 'accionable' | 'higiene')}
          className="px-2.5 py-1 text-xs rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
        >
          <option value="all">Accionables + Higiene</option>
          <option value="accionable">Solo accionables</option>
          <option value="higiene">Solo higiene</option>
        </select>

        <span className="text-xs text-[var(--text-muted)]">
          {groups.length} reglas · {filtered.length} ocurrencias
        </span>

        <div className="flex-1" />

        <button
          type="button"
          onClick={() => onGenerateScopePrompt(scopeRobot)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:brightness-110 cursor-pointer"
        >
          <FileCode2 className="w-3.5 h-3.5" />
          Prompt consolidado (.md)
        </button>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[320px_1fr]">
        <div className="border-r border-[var(--border-subtle)] overflow-y-auto p-2 space-y-1">
          {groups.map((g) => {
            const guide = project.guides[g.ruleId];
            const active = activeGroup?.ruleId === g.ruleId;
            const badgeStyle =
              g.severity === 'alta'
                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                : g.severity === 'media'
                ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                : 'bg-[var(--accent-soft)] text-[var(--accent)]';
            return (
              <button
                key={g.ruleId}
                type="button"
                onClick={() => onSelectRule(g.ruleId, scopeRobot)}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-selected)] border-[var(--accent)]/60'
                    : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${badgeStyle}`}>
                    {g.severity}
                  </span>
                  <span className="text-xs font-semibold text-[var(--text-primary)] truncate flex-1">
                    {guide?.title || g.ruleId}
                  </span>
                  <span className="font-mono-code text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    x{g.items.length}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)] truncate">
                  <span className="font-mono-code">{g.ruleId}</span> · {g.robots.slice(0, 3).join(', ')}
                  {g.robots.length > 3 ? ` +${g.robots.length - 3}` : ''}
                </div>
              </button>
            );
          })}
          {groups.length === 0 && (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              Sin hallazgos para este filtro.
            </div>
          )}
        </div>

        <div className="overflow-y-auto p-4 space-y-4">
          {activeGroup ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-[var(--warn)]" />
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      {activeGuide?.title || activeGroup.ruleId}
                    </h2>
                    <span className="font-mono-code text-[11px] px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                      {activeGroup.ruleId}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    {activeGroup.kind} · severidad {activeGroup.severity} · {activeGroup.items.length} ocurrencia(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onGenerateRulePrompt(activeGroup.ruleId, scopeRobot)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:brightness-110 cursor-pointer shrink-0"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  Abrir Prompt (.md)
                </button>
              </div>

              {activeGuide && (
                <div className="grid gap-3">
                  <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Por que puede fallar
                    </div>
                    <p className="text-xs text-[var(--text-primary)]">{activeGuide.why}</p>
                  </div>

                  <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Como queda un flujo bien estructurado
                    </div>
                    <pre className="font-mono-code text-[11.5px] p-2.5 rounded-md bg-[var(--code-bg)] border border-[var(--border-subtle)] overflow-x-auto text-[var(--text-primary)] whitespace-pre">
                      {activeGuide.pattern}
                    </pre>
                  </div>

                  <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Posible solucion
                    </div>
                    <p className="text-xs text-[var(--text-primary)]">{activeGuide.solution}</p>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
                <div className="px-3 py-2 border-b border-[var(--border-subtle)] text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Ocurrencias ({activeGroup.items.length})
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {activeGroup.items.map((item, idx) => (
                    <div
                      key={`${item.robot}-${item.line}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-[var(--bg-hover)]"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono-code text-[var(--text-primary)]">
                          <strong>{item.robot}</strong>
                          {item.line ? ` [${item.line}]` : ' (robot)'}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">{item.message}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToFlow(item.robot, item.line)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                      >
                        Ir al flujo
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="h-40 flex items-center justify-center text-xs text-[var(--text-muted)]">
              Sin reglas detectadas en este alcance.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
