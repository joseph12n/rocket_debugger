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
  project: DesktopProject;
  robot: DesktopRobot;
  selectedNodeId: string | null;
  selectedNodeRobot: string | null;
  navBackRobot: string | null;
  subrobotCache: Record<string, { loading: boolean; error: string | null; data: DesktopRobot | null }>;
  expandedSubrobots: Record<string, boolean>;
  onSelectNode: (node: DesktopNode, ownerRobot: string) => void;
  onToggleSubrobot: (expandKey: string, subName: string) => void;
  onExpandAllSubrobots: () => void;
  onCollapseAllSubrobots: () => void;
  onOpenSubrobot: (subName: string) => void;
  onNavBack: () => void;
  onOpenRobotPrompt: () => void;
}

function cmdColor(cmd: string, group: string): string {
  if (cmd === 'trycatch') return 'text-violet-400';
  if (cmd === 'evaluateIf' || cmd === 'for' || cmd === 'evaluatewhile') return 'text-amber-400';
  if (cmd === 'execRocketBotDB') return 'text-sky-400';
  if (cmd === 'execScriptPython') return 'text-emerald-400';
  if (cmd === 'module') return 'text-cyan-400';
  if (group === 'web') return 'text-blue-400';
  if (group === 'xlsx') return 'text-green-400';
  return 'text-[var(--accent)]';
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
    const map = new Map<string, { name: string; nodes: number; live: number; actionable: number }>();
    for (const r of project.robots) {
      map.set(r.name.toLowerCase(), {
        name: r.name,
        nodes: r.node_count,
        live: r.live_errors,
        actionable: r.actionable
      });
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
        <div className="ml-6 my-1 px-3 py-2 rounded-md border-l-2 border-[var(--warn)] bg-[var(--bg-app)] text-xs text-[var(--text-muted)]">
          Llamada recursiva a {subName} (omitida para evitar ciclo).
        </div>
      );
    }
    const entry = subrobotCache[lower];
    if (!entry || entry.loading) {
      return (
        <div className="ml-6 my-1 px-3 py-2 rounded-md border-l-2 border-[var(--accent)] bg-[var(--bg-app)] text-xs text-[var(--text-muted)]">
          Cargando subrobot {subName}...
        </div>
      );
    }
    if (entry.error || !entry.data) {
      return (
        <div className="ml-6 my-1 px-3 py-2 rounded-md border-l-2 border-[var(--danger)] bg-[var(--danger-soft)] text-xs text-[var(--danger)]">
          {entry.error || 'No se pudo cargar el subrobot.'}
        </div>
      );
    }
    const sub = entry.data;
    const nextVisited = new Set(visited);
    nextVisited.add(lower);
    const subNodes = filterTreeNodes(sub.tree, needle, onlyProblems);

    return (
      <div className="ml-6 my-1.5 pl-3 pr-2 py-2 rounded-r-lg border-l-2 border-[var(--accent)] bg-[var(--bg-app)]/70">
        <div className="flex items-center gap-2 pb-1.5 mb-1.5 border-b border-[var(--border-subtle)] text-xs">
          <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-semibold">
            subrobot
          </span>
          <span className="font-semibold text-[var(--text-primary)]">{sub.name}</span>
          <span className="text-[11px] font-mono-code text-[var(--text-muted)]">
            {sub.stats.commands} nodos · {sub.stats.vars} vars
          </span>
          {sub.stats.live_errors > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[var(--danger-soft)] text-[var(--danger)] text-[10px] font-semibold">
              {sub.stats.live_errors} vivos
            </span>
          )}
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => onOpenSubrobot(sub.name)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
            Abrir
          </button>
          <button
            type="button"
            onClick={() => onToggleSubrobot(expandKey, sub.name)}
            className="px-2 py-0.5 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] cursor-pointer"
          >
            Ocultar
          </button>
        </div>
        {subNodes.length > 0 ? (
          renderNodes(subNodes, sub.name, nextVisited, false)
        ) : (
          <div className="text-xs text-[var(--text-muted)] py-1">Sin nodos coincidentes.</div>
        )}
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
      <div className={isRoot ? '' : 'ml-4 pl-2.5 border-l border-[var(--border-subtle)]'}>
        {nodes.map((n) => {
          const isSelected = selectedNodeId === n.id && selectedNodeRobot === ownerRobot;
          const label =
            n.cmd === 'module' && n.module_name ? `${n.module_name}.${n.module_cmd}` : n.cmd;
          const expandKey = `${ownerRobot}:${n.id}`;
          const isExpanded = Boolean(expandedSubrobots[expandKey]);
          const subMeta = n.subrobot ? robotIndex.get(n.subrobot.toLowerCase()) : undefined;

          let rowTone = 'hover:bg-[var(--bg-hover)]';
          if (isSelected) {
            rowTone = 'bg-[var(--bg-selected)] ring-1 ring-inset ring-[var(--accent)]/60';
          } else if (n.has_live_error) {
            rowTone = 'bg-[var(--danger-soft)]/50 hover:bg-[var(--danger-soft)]';
          }

          return (
            <div key={`${ownerRobot}-${n.id}-${n.line}`}>
              <div
                className={`group flex items-center gap-2 px-2 py-1 rounded-md transition-colors my-0.5 ${rowTone}`}
              >
                <button
                  type="button"
                  onClick={() => onSelectNode(n, ownerRobot)}
                  className="flex items-center gap-2 flex-1 min-w-0 py-0.5 text-left cursor-pointer"
                >
                  <span className="font-mono-code text-[11px] text-[var(--text-muted)] min-w-[36px] shrink-0">
                    [{n.line}]
                  </span>

                  {n.has_live_error && (
                    <span title="Error vivo en logs" className="text-[var(--danger)] shrink-0">
                      <AlertCircle className="w-3.5 h-3.5" />
                    </span>
                  )}

                  <span className={`font-mono-code text-xs font-semibold shrink-0 ${cmdColor(n.cmd, n.group)}`}>
                    {label}
                  </span>

                  <span className="text-xs text-[var(--text-primary)] truncate flex-1">
                    {n.desc || n.params}
                  </span>
                </button>

                {n.subrobot && subMeta && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleSubrobot(expandKey, subMeta.name)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-110 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                      {isExpanded ? 'Ocultar' : `Desplegar (${subMeta.nodes})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSubrobot(subMeta.name)}
                      title={`Abrir ${subMeta.name}`}
                      className="p-1 rounded border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {n.subrobot && !subMeta && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--danger-soft)] text-[var(--danger)] shrink-0">
                    falta: {n.subrobot}
                  </span>
                )}

                {n.finding_rules.length > 0 && (
                  <span
                    title={n.finding_rules.join(', ')}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[var(--warn-soft)] text-[var(--warn)] shrink-0"
                  >
                    <AlertTriangle className="w-2.5 h-2.5" />
                    {n.finding_rules.length}
                  </span>
                )}

                {n.flags.stop_onerror && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono-code bg-[var(--danger-soft)] text-[var(--danger)] shrink-0">
                    stop
                  </span>
                )}
              </div>

              {n.subrobot && isExpanded && renderSubrobotInline(expandKey, n.subrobot, visited)}
              {n.children.length > 0 && renderNodes(n.children, ownerRobot, visited, false)}
              {n.else_branch.length > 0 && (
                <div className="mt-0.5">
                  <div className="ml-5 text-[10px] font-mono-code font-bold uppercase tracking-wider text-[var(--warn)] py-0.5">
                    {n.cmd === 'trycatch' ? 'CATCH' : 'ELSE'} [{n.line}]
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
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {navBackRobot && (
            <button
              type="button"
              onClick={onNavBack}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a {navBackRobot}
            </button>
          )}

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar lineas, comandos, subrobots o reglas..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <button
            type="button"
            onClick={() => setOnlyProblems((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
              onlyProblems
                ? 'bg-[var(--warn-soft)] border-[var(--warn)] text-[var(--warn)]'
                : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            Solo problemas
          </button>

          {robot.subrobots.length > 0 && (
            <button
              type="button"
              onClick={hasExpanded ? onCollapseAllSubrobots : onExpandAllSubrobots}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5" />
              {hasExpanded ? 'Colapsar subrobots' : 'Desplegar subrobots'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenRobotPrompt}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:brightness-110 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Prompt Lint (.md)
          </button>
        </div>

        {robot.subrobots.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[var(--text-muted)]">Subrobots:</span>
            {robot.subrobots.map((name) => {
              const meta = robotIndex.get(name.toLowerCase());
              if (!meta) {
                return (
                  <span
                    key={name}
                    className="px-2 py-0.5 rounded-full bg-[var(--danger-soft)] text-[var(--danger)] font-medium"
                  >
                    {name} (no existe)
                  </span>
                );
              }
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => onOpenSubrobot(meta.name)}
                  className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-110 font-medium cursor-pointer"
                >
                  {meta.name} · {meta.nodes}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {filteredTree.length > 0 ? (
          renderNodes(filteredTree, robot.name, new Set([robot.name.toLowerCase()]), true)
        ) : (
          <div className="h-40 flex items-center justify-center text-xs text-[var(--text-muted)]">
            {onlyProblems
              ? 'Este robot no tiene nodos marcados con errores vivos ni hallazgos de lint.'
              : 'Sin comandos coincidentes.'}
          </div>
        )}
      </div>
    </div>
  );
}
