import { useMemo, useState } from 'react';
import { ArrowUpRight, FileCode2, ShieldAlert } from 'lucide-react';
import type { DesktopFinding, DesktopProject, RuleGuide } from '../api/types';

interface Props {
  readonly project: DesktopProject;
  readonly selectedRobot: string | null;
  readonly selectedRuleId: string | null;
  readonly onSelectRule: (ruleId: string, scopeRobot?: string) => void;
  readonly onJumpToFlow: (robot: string, line: string) => void;
  readonly onGenerateRulePrompt: (ruleId: string, scopeRobot?: string) => void;
  readonly onGenerateScopePrompt: (scopeRobot?: string) => void;
}

interface RuleGroup {
  ruleId: string;
  severity: string;
  kind: string;
  items: DesktopFinding[];
  robots: string[];
}

const SEV_ORDER: Record<string, number> = { alta: 0, media: 1, baja: 2 };

function severityTone(severity: string): string {
  if (severity === 'alta') return 'text-[var(--danger)]';
  if (severity === 'media') return 'text-[var(--warn)]';
  return 'text-[var(--text-muted)]';
}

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
    return Array.from(map.entries())
      .map(([ruleId, data]) => ({
        ruleId,
        severity: data.severity,
        kind: data.kind,
        items: data.items,
        robots: Array.from(data.robots)
      }))
      .sort(
        (a, b) =>
          (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9) ||
          b.items.length - a.items.length ||
          a.ruleId.localeCompare(b.ruleId)
      );
  }, [filtered]);

  const activeGroup =
    groups.find((g) => g.ruleId === selectedRuleId) ?? groups[0] ?? null;

  const activeGuide: RuleGuide | undefined = activeGroup
    ? project.guides[activeGroup.ruleId]
    : undefined;

  const scopeRobot = scope === 'robot' ? selectedRobot ?? undefined : undefined;

  return (
    <div className="h-full flex flex-col">
      <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2.5 py-1 rounded cursor-pointer ${
                scope === 'all'
                  ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Proyecto
            </button>
            <button
              type="button"
              disabled={!selectedRobot}
              onClick={() => setScope('robot')}
              className={`px-2.5 py-1 rounded cursor-pointer disabled:opacity-40 ${
                scope === 'robot'
                  ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {selectedRobot ? `Solo ${selectedRobot}` : 'Robot actual'}
            </button>
          </div>

          <div className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-xs">
            {(['all', 'accionable', 'higiene'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`px-2 py-1 rounded cursor-pointer capitalize ${
                  kindFilter === k
                    ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {k === 'all' ? 'Todos' : k}
              </button>
            ))}
          </div>

          <span className="text-xs font-mono-code text-[var(--text-muted)]">
            {groups.length} reglas · {filtered.length} hallazgos
          </span>
        </div>

        <button
          type="button"
          onClick={() => onGenerateScopePrompt(scopeRobot)}
          className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-[var(--accent-solid)] text-white hover:brightness-110 cursor-pointer"
        >
          <FileCode2 className="w-3.5 h-3.5" />
          <span>Prompt del alcance (.md)</span>
        </button>
      </div>

      {groups.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-xs text-[var(--text-muted)] gap-2 p-8">
          <ShieldAlert className="w-5 h-5 text-[var(--ok)]" />
          <div className="text-[var(--text-primary)] font-medium">Sin hallazgos en este filtro</div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-5 border-r border-[var(--border-subtle)] overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {groups.map((g) => {
              const guide = project.guides[g.ruleId];
              const isSelected = activeGroup?.ruleId === g.ruleId;

              return (
                <button
                  key={g.ruleId}
                  type="button"
                  onClick={() => onSelectRule(g.ruleId, scopeRobot)}
                  className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[var(--bg-selected)]' : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-code text-xs font-semibold text-[var(--text-primary)] truncate">
                      {g.ruleId}
                    </span>
                    <div className="flex items-center gap-2 shrink-0 font-mono-code text-[11px]">
                      <span className={`uppercase font-semibold ${severityTone(g.severity)}`}>
                        {g.severity}
                      </span>
                      <span className="text-[var(--text-muted)]">x{g.items.length}</span>
                    </div>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                    {guide?.title || g.ruleId}
                  </div>
                  <div className="text-[11px] font-mono-code text-[var(--text-muted)] mt-1 truncate">
                    {g.kind} · {g.robots.slice(0, 3).join(', ')}
                    {g.robots.length > 3 ? ` +${g.robots.length - 3}` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7 overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {activeGroup && (
              <>
                <div className="p-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-code text-sm font-semibold text-[var(--text-primary)]">
                        {activeGroup.ruleId}
                      </span>
                      <span className={`font-mono-code text-[11px] uppercase font-semibold ${severityTone(activeGroup.severity)}`}>
                        {activeGroup.severity}
                      </span>
                      <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                        · {activeGroup.kind}
                      </span>
                    </div>
                    <h3 className="text-sm font-medium text-[var(--text-secondary)]">
                      {activeGuide?.title || activeGroup.ruleId}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => onGenerateRulePrompt(activeGroup.ruleId, scopeRobot)}
                    className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-[var(--accent-solid)] text-white hover:brightness-110 cursor-pointer shrink-0"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>Prompt de esta regla (.md)</span>
                  </button>
                </div>

                {activeGuide && (
                  <div className="p-4 space-y-4 max-w-[68ch]">
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Por qué puede fallar
                      </div>
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        {activeGuide.why}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Estructura recomendada
                      </div>
                      <pre className="p-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] font-mono-code text-[11px] leading-relaxed text-[var(--text-primary)] overflow-x-auto whitespace-pre-wrap">
                        {activeGuide.pattern}
                      </pre>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Solución directa
                      </div>
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        {activeGuide.solution}
                      </p>
                    </div>
                  </div>
                )}

                <div className="p-4 space-y-2">
                  <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                    Ocurrencias ({activeGroup.items.length})
                  </div>
                  <div className="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                    {activeGroup.items.map((item, idx) => (
                      <div
                        key={`${item.robot}-${item.line}-${idx}`}
                        className="py-2 px-1 flex items-center justify-between gap-3 text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-code font-medium text-[var(--text-primary)]">
                              {item.robot}
                            </span>
                            {item.line && (
                              <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                                L{item.line}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                            {item.message}
                          </div>
                        </div>

                        {item.line && (
                          <button
                            type="button"
                            onClick={() => onJumpToFlow(item.robot, item.line)}
                            className="btn-press inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                          >
                            <span>Ir al flujo</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
