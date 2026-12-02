import { AlertCircle, ArrowUpRight, FolderSearch } from 'lucide-react';
import type { DesktopErrorItem, DesktopRobot } from '../api/types';

interface Props {
  robot: DesktopRobot;
  logsDir: string | null;
  onPickLogsDir: () => void;
  onJumpToLine: (line: string) => void;
}

function ErrorBucket({
  title,
  hint,
  items,
  tone,
  onJumpToLine
}: {
  title: string;
  hint: string;
  items: DesktopErrorItem[];
  tone: 'danger' | 'warn' | 'muted';
  onJumpToLine: (line: string) => void;
}) {
  if (items.length === 0) return null;
  const badgeClass =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
      : tone === 'warn'
      ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]';

  return (
    <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <div>
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badgeClass}`}>
            {title} ({items.length})
          </span>
          <span className="ml-2 text-xs text-[var(--text-muted)]">{hint}</span>
        </div>
      </div>
      <div className="divide-y divide-[var(--border-subtle)]">
        {items.map((item, idx) => (
          <div
            key={`${item.signature}-${idx}`}
            className="px-3.5 py-2.5 flex items-start justify-between gap-3 hover:bg-[var(--bg-hover)]"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                  {item.line ? `[L${item.line}]` : '[L-]'} {item.command}
                </span>
                {item.version !== null && (
                  <span className="font-mono-code text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    v{item.version}
                  </span>
                )}
                <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                  x{item.occurrences}
                </span>
              </div>
              <div className="text-xs text-[var(--text-primary)] break-words">{item.message}</div>
            </div>
            {item.line && (
              <button
                type="button"
                onClick={() => onJumpToLine(item.line)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                Ver linea
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function ErrorsView({ robot, logsDir, onPickLogsDir, onJumpToLine }: Props) {
  const { errors } = robot;
  const total =
    errors.live.length +
    errors.payload_changed.length +
    errors.historical.length +
    errors.platform.length;

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            Atribucion temporal de errores ({robot.name})
          </div>
          <div className="text-[11px] font-mono-code text-[var(--text-muted)] truncate">
            {logsDir ? `Logs: ${logsDir}` : 'Sin carpeta logs/ detectada junto al .db'}
            {errors.noise_count > 0 ? ` · ${errors.noise_count} ruido de motor omitido` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={onPickLogsDir}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
        >
          <FolderSearch className="w-3.5 h-3.5" />
          Elegir carpeta de logs
        </button>
      </div>

      {total === 0 ? (
        <div className="p-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-center space-y-2">
          <AlertCircle className="w-5 h-5 text-[var(--ok)] mx-auto" />
          <div className="text-xs font-medium text-[var(--text-primary)]">
            Sin errores atribuidos para {robot.name}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {logsDir
              ? 'No se encontraron fallos del robot en los logs escaneados.'
              : 'Si tus archivos .log estan en otra carpeta, seleccionala arriba.'}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <ErrorBucket
            title="Vivos"
            hint="Ocurrieron en el snapshot actual sin cambios posteriores"
            items={errors.live}
            tone="danger"
            onJumpToLine={onJumpToLine}
          />
          <ErrorBucket
            title="Payload cambiado"
            hint="El nodo sigue ahi pero sus parametros cambiaron tras el fallo"
            items={errors.payload_changed}
            tone="warn"
            onJumpToLine={onJumpToLine}
          />
          <ErrorBucket
            title="Plataforma / Modulo"
            hint="Errores de entorno o modulos externos"
            items={errors.platform}
            tone="warn"
            onJumpToLine={onJumpToLine}
          />
          <ErrorBucket
            title="Historicos"
            hint="Pertenecen a snapshots anteriores ya reemplazados"
            items={errors.historical}
            tone="muted"
            onJumpToLine={onJumpToLine}
          />
        </div>
      )}
    </div>
  );
}
