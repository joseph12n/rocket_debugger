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
  readonly project: DesktopProject;
  readonly selectedNode: DesktopNode | null;
  readonly selectedNodeRobot: string | null;
  readonly promptState: PromptState | null;
  readonly onPromptChange: (text: string) => void;
  readonly onPromptTogglePack: (include: boolean) => void;
  readonly onPromptReset: () => void;
  readonly onPromptCopy: () => void;
  readonly onPromptSave: () => void;
  readonly onPromptClose: () => void;
  readonly onBuildNodePrompt: (node: DesktopNode, ownerRobot: string) => void;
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
        <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {promptState.title}
            </span>
          </div>
          <button
            type="button"
            onClick={onPromptClose}
            title="Cerrar editor"
            className="btn-press p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={promptState.includePack}
              onChange={(e) => onPromptTogglePack(e.target.checked)}
              className="accent-[var(--accent-solid)]"
            />
            <span>Adjuntar Context Pack (~2k tokens)</span>
          </label>
          <span className="font-mono-code text-[11px] text-[var(--text-muted)]">redactado</span>
        </div>

        <div className="flex-1 min-h-0 p-3 flex flex-col">
          {promptState.loading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)]">
              Generando prompt Markdown...
            </div>
          ) : (
            <textarea
              value={promptState.text}
              onChange={(e) => onPromptChange(e.target.value)}
              spellCheck={false}
              className="flex-1 w-full resize-none rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 font-mono-code text-xs leading-relaxed text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          )}
        </div>

        <div className="px-3.5 py-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onPromptReset}
            className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPromptCopy}
              className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar</span>
            </button>
            <button
              type="button"
              onClick={onPromptSave}
              className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-[var(--accent-solid)] text-white hover:brightness-110 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Guardar .md</span>
            </button>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="h-full flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-panel)]">
      <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] flex items-center gap-2">
        <Code2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
        <span className="text-xs font-semibold text-[var(--text-primary)]">Inspector</span>
      </div>

      {!selectedNode || !selectedNodeRobot ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-2 text-xs text-[var(--text-muted)]">
          <p className="text-[var(--text-secondary)] font-medium">Sin nodo seleccionado</p>
          <p className="max-w-[28ch]">
            Haz clic en cualquier comando del flujo para inspeccionar sus parámetros redactados, flags y alertas.
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] text-xs">
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono-code font-semibold text-[var(--text-primary)] truncate">
                [{selectedNode.line}] {selectedNode.cmd}
              </span>
              <span className="font-mono-code text-[11px] text-[var(--text-muted)] shrink-0">
                {selectedNode.id.slice(0, 8)}
              </span>
            </div>

            {selectedNode.desc && (
              <p className="text-[var(--text-secondary)] leading-relaxed">{selectedNode.desc}</p>
            )}

            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1 text-[11px]">
              <div>
                <dt className="text-[var(--text-muted)]">Robot</dt>
                <dd className="font-mono-code text-[var(--text-primary)] truncate">{selectedNodeRobot}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Grupo / run_when</dt>
                <dd className="font-mono-code text-[var(--text-primary)] truncate">
                  {selectedNode.group || '-'} · {selectedNode.flags.run_when}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">stop_onerror</dt>
                <dd className="font-mono-code text-[var(--text-primary)]">
                  {String(selectedNode.flags.stop_onerror)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">run_onerror</dt>
                <dd className="font-mono-code text-[var(--text-primary)]">
                  {String(selectedNode.flags.run_onerror)}
                </dd>
              </div>
              {selectedNode.write_var && (
                <div className="col-span-2">
                  <dt className="text-[var(--text-muted)]">Variable destino</dt>
                  <dd className="font-mono-code text-[var(--accent)]">{`{${selectedNode.write_var}}`}</dd>
                </div>
              )}
            </dl>

            <button
              type="button"
              onClick={() => onBuildNodePrompt(selectedNode, selectedNodeRobot)}
              className="btn-press w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-solid)] text-white text-xs font-medium hover:brightness-110 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Generar prompt de este nodo (.md)</span>
            </button>
          </div>

          {selectedNode.finding_rules.length > 0 && (
            <div className="p-3.5 space-y-2.5 bg-[var(--warn-soft)]/50">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--warn)]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Alertas en esta línea</span>
              </div>
              <div className="space-y-2">
                {selectedNode.finding_rules.map((rule) => {
                  const g = project.guides[rule];
                  return (
                    <div key={rule} className="space-y-0.5">
                      <div className="font-mono-code font-semibold text-[11px] text-[var(--text-primary)]">
                        {rule}
                      </div>
                      {g && <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{g.why}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="p-3.5 space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              Parámetros (redactados)
            </div>
            <pre className="p-2.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] font-mono-code text-[11px] leading-relaxed text-[var(--text-primary)] overflow-x-auto whitespace-pre-wrap break-all">
              {selectedNode.parsed_params
                ? JSON.stringify(selectedNode.parsed_params, null, 2)
                : selectedNode.params || '(sin parámetros)'}
            </pre>
          </div>
        </div>
      )}
    </aside>
  );
}
