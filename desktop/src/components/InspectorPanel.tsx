import { Copy, Download, FileCode2, RotateCcw, X, AlertTriangle, Code2 } from 'lucide-react';
import type { DesktopNode, DesktopProject } from '../api/types';

export interface PromptState {
  title: string;
  filename: string;
  text: string;
  defaultText: string;
  includePack: boolean;
  loading: boolean;
}

interface Props {
  project: DesktopProject;
  selectedNode: DesktopNode | null;
  selectedNodeRobot: string | null;
  promptState: PromptState | null;
  onPromptChange: (text: string) => void;
  onPromptTogglePack: (include: boolean) => void;
  onPromptReset: () => void;
  onPromptCopy: () => void;
  onPromptSave: () => void;
  onPromptClose: () => void;
  onBuildNodePrompt: (node: DesktopNode, ownerRobot: string) => void;
}

export function InspectorPanel({
  project,
  selectedNode,
  selectedNodeRobot,
  promptState,
  onPromptChange,
  onPromptTogglePack,
  onPromptReset,
  onPromptCopy,
  onPromptSave,
  onPromptClose,
  onBuildNodePrompt
}: Props) {
  if (promptState) {
    return (
      <aside className="h-full flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {promptState.title}
            </span>
          </div>
          <button
            type="button"
            onClick={onPromptClose}
            className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={promptState.includePack}
              onChange={(e) => onPromptTogglePack(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Adjuntar Context Pack (~2k tokens)</span>
          </label>
          <span className="text-[11px] text-[var(--text-muted)]">Redactado automaticamente</span>
        </div>

        <div className="flex-1 p-3 flex flex-col min-h-0">
          {promptState.loading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)]">
              Generando prompt Markdown...
            </div>
          ) : (
            <textarea
              value={promptState.text}
              onChange={(e) => onPromptChange(e.target.value)}
              className="flex-1 w-full resize-none rounded-lg p-3 font-mono-code text-[11.5px] leading-relaxed bg-[var(--code-bg)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          )}
        </div>

        <div className="px-3.5 py-2.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPromptReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={onPromptCopy}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Copiar
          </button>
          <button
            type="button"
            onClick={onPromptSave}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:brightness-110 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Guardar .md
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="h-full flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-panel)]">
      <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-2">
        <Code2 className="w-4 h-4 text-[var(--accent)]" />
        <span className="text-xs font-semibold text-[var(--text-primary)]">Inspector de nodo</span>
      </div>

      {selectedNode && selectedNodeRobot ? (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-code text-xs font-bold text-[var(--text-primary)]">
                [{selectedNode.line}] {selectedNode.cmd}
              </span>
              <span className="font-mono-code text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                {selectedNode.id.slice(0, 8)}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Robot: <strong className="text-[var(--text-primary)]">{selectedNodeRobot}</strong> · Grupo:{' '}
              {selectedNode.group || 'n/a'} · run_when: {selectedNode.flags.run_when}
            </div>
            {selectedNode.desc && (
              <div className="text-xs text-[var(--text-primary)] pt-1">{selectedNode.desc}</div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onBuildNodePrompt(selectedNode, selectedNodeRobot)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-white hover:brightness-110 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Generar prompt de este nodo (.md)
          </button>

          {selectedNode.finding_rules.length > 0 && (
            <div className="p-2.5 rounded-lg border border-[var(--warn)]/40 bg-[var(--warn-soft)]/50 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--warn)]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Alertas en esta linea</span>
              </div>
              {selectedNode.finding_rules.map((rule) => {
                const guide = project.guides[rule];
                return (
                  <div key={rule} className="text-xs">
                    <div className="font-mono-code font-semibold text-[var(--text-primary)]">
                      {rule}
                    </div>
                    {guide && (
                      <div className="text-[11px] text-[var(--text-secondary)]">{guide.why}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-1">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Parametros (redactados)
            </div>
            <pre className="font-mono-code text-[11.5px] p-3 rounded-lg bg-[var(--code-bg)] border border-[var(--border-subtle)] overflow-x-auto text-[var(--text-primary)] whitespace-pre-wrap break-words">
              {selectedNode.parsed_params
                ? JSON.stringify(selectedNode.parsed_params, null, 2)
                : selectedNode.params || '(vacio)'}
            </pre>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="p-2 rounded-md bg-[var(--bg-elevated)]">
              <div className="text-[var(--text-muted)]">stop_onerror</div>
              <div className="font-mono-code text-[var(--text-primary)]">
                {String(selectedNode.flags.stop_onerror)}
              </div>
            </div>
            <div className="p-2 rounded-md bg-[var(--bg-elevated)]">
              <div className="text-[var(--text-muted)]">run_onerror</div>
              <div className="font-mono-code text-[var(--text-primary)]">
                {String(selectedNode.flags.run_onerror)}
              </div>
            </div>
            {selectedNode.write_var && (
              <div className="col-span-2 p-2 rounded-md bg-[var(--bg-elevated)]">
                <div className="text-[var(--text-muted)]">Variable destino</div>
                <div className="font-mono-code text-[var(--text-primary)]">
                  {`{${selectedNode.write_var}}`}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-[var(--text-muted)]">
          Haz clic en cualquier nodo del flujo (o dentro de un subrobot desplegado) para inspeccionarlo,
          o pulsa &laquo;Prompt Lint (.md)&raquo; para generar un prompt editable.
        </div>
      )}
    </aside>
  );
}
