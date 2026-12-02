import { AlertCircle, ArrowUpRight, FolderSearch } from 'lucide-react';
import type { DesktopErrorItem, DesktopRobot } from '../api/types';

interface Props {
  readonly robot: DesktopRobot;
  readonly logsDir: string | null;
  readonly onPickLogsDir: () => void;
  readonly onJumpToLine: (line: string) => void;
}

interface BucketProps {
  readonly title: string;
  readonly hint: string;
  readonly items: DesktopErrorItem[];
  readonly tone: 'danger' | 'warn' | 'muted';
  readonly onJumpToLine: (line: string) => void;
}

function ErrorBucket({ title, hint, items, tone, onJumpToLine }: BucketProps) {
  if (items.length === 0) return null;
  let titleClass = 'text-[var(--text-secondary)]';
  if (tone === 'danger') titleClass = 'text-[var(--danger)]';
  else if (tone === 'warn') titleClass = 'text-[var(--warn)]';

  return (
    <section className="space-y-2">
      <div className="flex items-baseline gap-2 text-xs">
        <span className={`font-semibold ${titleClass}`}>
          {title} ({items.length})
        </span>
        <span className="text-[var(--text-muted)]">{hint}</span>
      </div>
      <div className="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
        {items.map((item, idx) => (
          <div
            key={`${item.signature}-${idx}`}
            className="py-2.5 px-2 flex items-start justify-between gap-3 hover:bg-[var(--bg-hover)]"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono-code">
                <span className="font-semibold text-[var(--text-primary)]">
                  {item.line ? `[L${item.line}]` : '[L-]'} {item.command}
                </span>
                {item.version !== null && (
                  <span className="text-[11px] text-[var(--text-secondary)]">v{item.version}</span>
                )}
                <span className="text-[11px] text-[var(--text-muted)]">x{item.occurrences}</span>
              </div>
              <div className="text-xs text-[var(--text-secondary)] font-mono-code break-words">
                {item.message}
              </div>
            </div>
            {item.line && (
              <button
                type="button"
                onClick={() => onJumpToLine(item.line)}
                className="btn-press inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <span>Ver línea</span>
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
    <div className="h-full flex flex-col">
      <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-[var(--text-muted)]">Carpeta de logs:</span>
          <span className="font-mono-code text-[var(--text-primary)] truncate" title={logsDir || ''}>
            {logsDir || 'no detectada automáticamente'}
          </span>
        </div>
        <button
          type="button"
          onClick={onPickLogsDir}
          className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer shrink-0"
        >
          <FolderSearch className="w-3.5 h-3.5" />
          <span>Elegir carpeta de logs</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {total === 0 ? (
          <div className="max-w-md mx-auto mt-10 text-center space-y-2.5">
            <AlertCircle className="w-5 h-5 text-[var(--text-muted)] mx-auto" />
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Sin errores registrados para {robot.name}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {logsDir
                ? `Se analizaron los logs de la carpeta activa sin errores atribuibles a este robot (ruido filtrado: ${errors.noise_count}).`
                : 'Selecciona la carpeta donde Rocketbot guarda sus archivos .log para cruzar errores reales contra cada snapshot.'}
            </p>
          </div>
        ) : (
          <>
            <ErrorBucket
              title="Errores vivos"
              hint="Ocurrieron sobre el snapshot actual con los mismos parámetros"
              items={errors.live}
              tone="danger"
              onJumpToLine={onJumpToLine}
            />
            <ErrorBucket
              title="Parámetros cambiados"
              hint="El nodo sigue en el snapshot actual pero sus parámetros cambiaron"
              items={errors.payload_changed}
              tone="warn"
              onJumpToLine={onJumpToLine}
            />
            <ErrorBucket
              title="Históricos"
              hint="Pertenecen a snapshots anteriores ya sustituidos"
              items={errors.historical}
              tone="muted"
              onJumpToLine={onJumpToLine}
            />
            <ErrorBucket
              title="Plataforma / entorno"
              hint="Fallos externos al flujo del robot"
              items={errors.platform}
              tone="muted"
              onJumpToLine={onJumpToLine}
            />
          </>
        )}
      </div>
    </div>
  );
}
