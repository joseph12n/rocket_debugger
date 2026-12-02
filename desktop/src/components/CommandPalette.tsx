import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Bot, AlertTriangle, Code2, Variable } from 'lucide-react';
import type { DesktopNode, DesktopProject, DesktopRobot } from '../api/types';

interface Props {
  readonly open: boolean;
  readonly project: DesktopProject;
  readonly robot: DesktopRobot | null;
  readonly onClose: () => void;
  readonly onSelectRobot: (name: string) => void;
  readonly onSelectNode: (node: DesktopNode, ownerRobot: string) => void;
  readonly onSelectRule: (ruleId: string) => void;
}

interface PaletteItem {
  id: string;
  kind: 'robot' | 'node' | 'rule' | 'var';
  title: string;
  subtitle: string;
  action: () => void;
}

function flattenNodes(nodes: DesktopNode[], out: DesktopNode[] = []): DesktopNode[] {
  for (const n of nodes) {
    out.push(n);
    flattenNodes(n.children, out);
    flattenNodes(n.else_branch, out);
  }
  return out;
}

export function CommandPalette({
  open,
  project,
  robot,
  onClose,
  onSelectRobot,
  onSelectNode,
  onSelectRule
}: Props) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      inputRef.current?.focus();
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    for (const r of project.robots) {
      out.push({
        id: `robot:${r.name}`,
        kind: 'robot',
        title: r.name,
        subtitle: `Robot · ${r.node_count} nodos · ${r.live_errors} vivos · ${r.actionable} acc`,
        action: () => {
          onSelectRobot(r.name);
          onClose();
        }
      });
    }

    const seenRules = new Set<string>();
    for (const f of project.findings) {
      if (seenRules.has(f.rule_id)) continue;
      seenRules.add(f.rule_id);
      const guide = project.guides[f.rule_id];
      out.push({
        id: `rule:${f.rule_id}`,
        kind: 'rule',
        title: f.rule_id,
        subtitle: `Regla Lint · ${guide?.title || f.message}`,
        action: () => {
          onSelectRule(f.rule_id);
          onClose();
        }
      });
    }

    if (robot) {
      for (const n of flattenNodes(robot.tree)) {
        const label = n.cmd === 'module' && n.module_name ? `${n.module_name}.${n.module_cmd}` : n.cmd;
        const snippet = n.desc || n.params.slice(0, 60);
        out.push({
          id: `node:${robot.name}:${n.id}`,
          kind: 'node',
          title: `[L${n.line}] ${label}`,
          subtitle: `${robot.name} · ${snippet}`,
          action: () => {
            onSelectNode(n, robot.name);
            onClose();
          }
        });
      }
      for (const v of robot.vars) {
        const valPreview = v.value ? ` = ${v.value.slice(0, 40)}` : '';
        out.push({
          id: `var:${robot.name}:${v.name}`,
          kind: 'var',
          title: `{${v.name}}`,
          subtitle: `Variable en ${robot.name}${valPreview}`,
          action: () => {
            onClose();
          }
        });
      }
    }
    return out;
  }, [project, robot, onSelectRobot, onSelectNode, onSelectRule, onClose]);

  if (!open) return null;

  const needle = query.trim().toLowerCase();
  const visible = (needle
    ? items.filter((i) => `${i.title} ${i.subtitle}`.toLowerCase().includes(needle))
    : items
  ).slice(0, 35);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <button
        type="button"
        aria-label="Cerrar paleta"
        onClick={onClose}
        className="fixed inset-0 bg-black/55 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 w-full max-w-xl rounded-md border border-[var(--border-strong)] bg-[var(--bg-panel)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && visible[0]) visible[0].action();
            }}
            placeholder="Buscar robots, comandos, variables o reglas de lint..."
            className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="text-[10px] font-mono-code px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[52vh] overflow-y-auto divide-y divide-[var(--border-subtle)]/60">
          {visible.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.action}
              className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[var(--bg-hover)] text-left cursor-pointer"
            >
              {item.kind === 'robot' && <Bot className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
              {item.kind === 'rule' && <AlertTriangle className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" />}
              {item.kind === 'node' && <Code2 className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />}
              {item.kind === 'var' && <Variable className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-mono-code font-medium text-[var(--text-primary)] truncate">
                  {item.title}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] truncate">{item.subtitle}</div>
              </div>
            </button>
          ))}
          {visible.length === 0 && (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              Sin resultados para &ldquo;{query}&rdquo;.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
