import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  AlertTriangle,
  Filter,
  FileCode2,
  GitBranch,
  Search,
  ExternalLink
} from 'lucide-react';
import type { DesktopNode, DesktopProject, DesktopRobot } from '../api/types';

interface Props {
  readonly project: DesktopProject;
  readonly robot: DesktopRobot;
  readonly selectedNodeId: string | null;
  readonly selectedNodeRobot: string | null;
  readonly navBackRobot: string | null;
  readonly subrobotCache: Record<string, { loading: boolean; error: string | null; data: DesktopRobot | null }>;
  readonly expandedSubrobots: Record<string, boolean>;
  readonly onSelectNode: (node: DesktopNode, ownerRobot: string) => void;
  readonly onToggleSubrobot: (expandKey: string, subName: string) => void;
  readonly onExpandAllSubrobots: () => void;
  readonly onCollapseAllSubrobots: () => void;
  readonly onOpenSubrobot: (subName: string) => void;
  readonly onNavBack: () => void;
  readonly onOpenRobotPrompt: () => void;
}

function cmdColor(cmd: string): string {
  if (cmd === 'trycatch' || cmd === 'evaluateIf' || cmd === 'for' || cmd === 'evaluatewhile') {
    return 'text-[var(--syn-control)]';
  }
  if (cmd === 'execRocketBotDB' || cmd === 'module') {
    return 'text-[var(--syn-sub)]';
  }
  return 'text-[var(--syn-cmd)]';
}

function filterTreeNodes(nodes: DesktopNode[], needle: string, onlyProblems: boolean): DesktopNode[] {
  const out: DesktopNode[] = [];
  for (const n of nodes) {
    const kids = filterTreeNodes(n.children, needle, onlyProblems);
    const elses = filterTreeNodes(n.else_branch, needle, onlyProblems);
    const textHit =
      !needle ||
      `${n.line} ${n.cmd} ${n.module_name} ${n.module_cmd} ${n.subrobot} ${n.desc} ${n.params} ${n.finding_rules.join(' ')}`
        .toLowerCase()
        .includes(needle);
    const problemHit = !onlyProblems || n.has_live_error || n.finding_rules.length > 0;
    if ((textHit && problemHit) || kids.length > 0 || elses.length > 0) {
      out.push({ ...n, children: kids, else_branch: elses });
    }
  }
  return out;
}

export function FlowView({
  project,
  robot,
  selectedNodeId,
  selectedNodeRobot,
  navBackRobot,
  subrobotCache,
  expandedSubrobots,
  onSelectNode,
  onToggleSubrobot,
  onExpandAllSubrobots,
  onCollapseAllSubrobots,
  onOpenSubrobot,
  onNavBack,
  onOpenRobotPrompt
}: Props) {
  const [query, setQuery] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);

  const robotIndex = useMemo(() => {
    const map = new Map<string, { name: string; nodes: number }>();
    for (const r of project.robots) {
      map.set(r.name.toLowerCase(), { name: r.name, nodes: r.node_count });
    }
    return map;
  }, [project.robots]);

  const needle = query.trim().toLowerCase();
  const filteredTree = useMemo(
    () => filterTreeNodes(robot.tree, needle, onlyProblems),
    [robot.tree, needle, onlyProblems]
  );

  const hasExpanded = Object.keys(expandedSubrobots).length > 0;

  function renderSubrobotInline(expandKey: string, subName: string, visited: Set<string>) {
    const lower = subName.toLowerCase();
    if (visited.has(lower)) {
      return (
        <div className="ml-6 my-1.5 px-3 py-2 rounded border border-[var(--border-strong)] bg-[var(--bg-panel)] text-xs text-[var(--text-secondary)]">
          Llamada recursiva a <span className="font-mono-code text-[var(--text-primary)]">{subName}</span> omitida para evitar ciclo.
        </div>
      );
    }
    const entry = subrobotCache[lower];
    if (!entry || entry.loading) {
      return (
        <div className="ml-6 my-1.5 px-3 py-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-xs text-[var(--text-muted)]">
          Cargando subrobot {subName}...
        </div>
      );
    }
    if (entry.error || !entry.data) {
      return (
        <div className="ml-6 my-1.5 px-3 py-2 rounded border border-[var(--danger)]/40 bg-[var(--danger-soft)] text-xs text-[var(--danger)]">
          {entry.error || 'No se pudo cargar el subrobot.'}
        </div>
      );
    }
    const sub = entry.data;
    const nextVisited = new Set(visited);
    nextVisited.add(lower);
    const subNodes = filterTreeNodes(sub.tree, needle, onlyProblems);

    return (
      <div className="ml-6 my-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-panel)] overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs">
          <GitBranch className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span className="font-mono-code font-semibold text-[var(--text-primary)]">{sub.name}</span>
          <span className="text-[11px] font-mono-code text-[var(--text-muted)]">
            {sub.stats.commands} nodos · {sub.stats.vars} vars
          </span>
          {sub.stats.live_errors > 0 && (
            <span className="font-mono-code text-[11px] text-[var(--danger)] font-medium">
              · {sub.stats.live_errors} vivos
            </span>
          )}
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => onOpenSubrobot(sub.name)}
            className="btn-press inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Abrir</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleSubrobot(expandKey, sub.name)}
            className="btn-press px-2 py-0.5 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] cursor-pointer"
          >
            Ocultar
          </button>
        </div>
        <div className="px-2 py-1.5">
          {subNodes.length > 0 ? (
            renderNodes(subNodes, sub.name, nextVisited, false)
          ) : (
            <div className="text-xs text-[var(--text-muted)] px-2 py-1">Sin nodos coincidentes.</div>
          )}
        </div>
      </div>
    );
  }

  function renderNodes(
    nodes: DesktopNode[],
    ownerRobot: string,
    visited: Set<string>,
    isRoot: boolean
  ) {
    return (
      <div className={isRoot ? '' : 'ml-5 pl-3 border-l border-[var(--border-subtle)]'}>
        {nodes.map((n) => {
          const isSelected = selectedNodeId === n.id && selectedNodeRobot === ownerRobot;
          const label =
            n.cmd === 'module' && n.module_name ? `${n.module_name}.${n.module_cmd}` : n.cmd;
          const expandKey = `${ownerRobot}:${n.id}`;
          const isExpanded = Boolean(expandedSubrobots[expandKey]);
          const subMeta = n.subrobot ? robotIndex.get(n.subrobot.toLowerCase()) : undefined;

          let rowTone = 'hover:bg-[var(--bg-hover)]';
          if (isSelected) {
            rowTone = 'bg-[var(--bg-selected)] ring-1 ring-inset ring-[var(--accent)]/40';
          } else if (n.has_live_error) {
            rowTone = 'bg-[var(--danger-soft)]/60 hover:bg-[var(--danger-soft)]';
          }

          return (
            <div key={`${ownerRobot}-${n.id}-${n.line}`}>
              <div
                className={`group flex items-center gap-2 px-2 py-1 rounded transition-colors my-px ${rowTone}`}
              >
                <button
                  type="button"
                  onClick={() => onSelectNode(n, ownerRobot)}
                  className="flex items-center gap-2.5 flex-1 min-w-0 py-0.5 text-left cursor-pointer"
                >
                  <span className="font-mono-code text-[11px] text-[var(--text-muted)] w-[42px] text-right shrink-0">
                    {n.line}
                  </span>

                  {n.has_live_error && (
                    <span title="Error vivo en logs" className="text-[var(--danger)] shrink-0">
                      <AlertCircle className="w-3.5 h-3.5" />
                    </span>
                  )}

                  <span className={`font-mono-code text-xs font-medium shrink-0 ${cmdColor(n.cmd)}`}>
                    {label}
                  </span>

                  <span className="text-xs text-[var(--text-secondary)] truncate flex-1">
                    {n.desc || n.params}
                  </span>
                </button>

                {n.subrobot && subMeta && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleSubrobot(expandKey, subMeta.name)}
                      className="btn-press inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                      <span>{isExpanded ? 'Ocultar' : `Desplegar (${subMeta.nodes})`}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSubrobot(subMeta.name)}
                      title={`Abrir ${subMeta.name}`}
                      className="btn-press p-1 rounded border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {n.subrobot && !subMeta && (
                  <span className="px-1.5 py-0.5 rounded text-[11px] font-mono-code bg-[var(--danger-soft)] text-[var(--danger)] shrink-0">
                    falta: {n.subrobot}
                  </span>
                )}

                {n.finding_rules.length > 0 && (
                  <span
                    title={n.finding_rules.join(', ')}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono-code bg-[var(--warn-soft)] text-[var(--warn)] shrink-0"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>{n.finding_rules.length}</span>
                  </span>
                )}

                {n.flags.stop_onerror && (
                  <span className="px-1.5 py-0.5 rounded text-[11px] font-mono-code bg-[var(--danger-soft)] text-[var(--danger)] shrink-0">
                    stop
                  </span>
                )}
              </div>

              {n.subrobot && subMeta && isExpanded && renderSubrobotInline(expandKey, subMeta.name, visited)}

              {n.children.length > 0 && renderNodes(n.children, ownerRobot, visited, false)}

              {n.else_branch.length > 0 && (
                <div className="ml-5 pl-3 border-l border-[var(--border-subtle)]">
                  <div className="text-[11px] font-mono-code font-medium text-[var(--syn-control)] py-0.5 px-2">
                    {n.cmd === 'trycatch' ? `catch (${n.line})` : `else (${n.line})`}
                  </div>
                  {renderNodes(n.else_branch, ownerRobot, visited, false)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center gap-2">
        {navBackRobot && (
          <button
            type="button"
            onClick={onNavBack}
            className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{navBackRobot}</span>
          </button>
        )}

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar lineas, comandos, subrobots o reglas..."
            className="w-full pl-8 pr-3 py-1 text-xs rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <button
          type="button"
          onClick={() => setOnlyProblems((v) => !v)}
          className={`btn-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs border cursor-pointer ${
            onlyProblems
              ? 'bg-[var(--warn-soft)] border-[var(--warn)] text-[var(--warn)] font-medium'
              : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
          <span>Solo problemas</span>
        </button>

        {robot.subrobots.length > 0 && (
          <button
            type="button"
            onClick={hasExpanded ? onCollapseAllSubrobots : onExpandAllSubrobots}
            className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>{hasExpanded ? 'Colapsar subrobots' : `Desplegar subrobots (${robot.subrobots.length})`}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenRobotPrompt}
          className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-[var(--accent-solid)] text-white hover:brightness-110 cursor-pointer"
        >
          <FileCode2 className="w-3.5 h-3.5" />
          <span>Prompt (.md)</span>
        </button>
      </div>

      {robot.subrobots.length > 0 && (
        <div className="px-3.5 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-muted)]">Subrobots:</span>
          {robot.subrobots.map((subName) => {
            const meta = robotIndex.get(subName.toLowerCase());
            if (!meta) {
              return (
                <span
                  key={subName}
                  className="px-1.5 py-0.5 rounded font-mono-code text-[11px] bg-[var(--danger-soft)] text-[var(--danger)]"
                >
                  {subName} (no existe)
                </span>
              );
            }
            return (
              <button
                key={subName}
                type="button"
                onClick={() => onOpenSubrobot(meta.name)}
                className="btn-press px-1.5 py-0.5 rounded font-mono-code text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
              >
                {meta.name} · {meta.nodes}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-3 py-2.5">
        {filteredTree.length > 0 ? (
          renderNodes(filteredTree, robot.name, new Set([robot.name.toLowerCase()]), true)
        ) : (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            {onlyProblems
              ? 'Este robot no tiene nodos con errores vivos ni hallazgos de lint.'
              : 'Sin comandos que coincidan con el filtro.'}
          </div>
        )}
      </div>
    </div>
  );
}
