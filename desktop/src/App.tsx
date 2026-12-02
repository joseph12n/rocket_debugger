import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bug,
  FileCode2,
  FolderSearch,
  GitBranch,
  GitCompare,
  Moon,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Variable
} from 'lucide-react';
import {
  buildPrompt,
  discoverDatabases,
  initialDbPath,
  isTauriRuntime,
  listenDatabaseChanged,
  loadProject,
  loadRecents,
  loadRobot,
  loadTheme,
  mcpServerStatus,
  pickDbFile,
  pickLogsDir,
  pushRecent,
  removeRecent,
  saveMarkdown,
  saveTheme,
  toggleMcpServer,
  watchDatabase
} from './api/bridge';
import type {
  DesktopNode,
  DesktopProject,
  DesktopRobot,
  DiscoveredDb,
  McpStatus,
  PromptRequest,
  RecentDb
} from './api/types';
import { CommandPalette } from './components/CommandPalette';
import { DiffView } from './components/DiffView';
import { ErrorsView } from './components/ErrorsView';
import { FlowView } from './components/FlowView';
import { InspectorPanel, type PromptState } from './components/InspectorPanel';
import { LintView } from './components/LintView';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { VarsView } from './components/VarsView';
import { WelcomeView } from './components/WelcomeView';

type ActiveTab = 'flow' | 'lint' | 'errors' | 'vars' | 'diff';

interface SubrobotEntry {
  loading: boolean;
  error: string | null;
  data: DesktopRobot | null;
}

interface PromptJob {
  title: string;
  filename: string;
  request: Omit<PromptRequest, 'include_context_pack'>;
}

function collectSubrobotNodes(
  nodes: DesktopNode[],
  ownerRobot: string,
  out: Array<{ key: string; subName: string }> = []
): Array<{ key: string; subName: string }> {
  for (const n of nodes) {
    if (n.subrobot) {
      out.push({ key: `${ownerRobot}:${n.id}`, subName: n.subrobot });
    }
    collectSubrobotNodes(n.children, ownerRobot, out);
    collectSubrobotNodes(n.else_branch, ownerRobot, out);
  }
  return out;
}

function findNodeByLine(nodes: DesktopNode[], line: string): DesktopNode | null {
  for (const n of nodes) {
    if (n.line === line) return n;
    const hit = findNodeByLine(n.children, line) || findNodeByLine(n.else_branch, line);
    if (hit) return hit;
  }
  return null;
}

function tabBadgeClass(tone: 'danger' | 'warn' | 'neutral'): string {
  if (tone === 'danger') return 'text-[var(--danger)]';
  if (tone === 'warn') return 'text-[var(--warn)]';
  return 'text-[var(--text-muted)]';
}

export function App() {
  const isTauri = useMemo(() => isTauriRuntime(), []);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadTheme());
  const [recents, setRecents] = useState<RecentDb[]>(() => loadRecents());
  const [discovered, setDiscovered] = useState<DiscoveredDb[]>([]);

  const [project, setProject] = useState<DesktopProject | null>(null);
  const [logsDirOverride, setLogsDirOverride] = useState<string | null>(null);
  const [selectedRobotName, setSelectedRobotName] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<number | null>(null);
  const [robot, setRobot] = useState<DesktopRobot | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('flow');
  const [loadingProject, setLoadingProject] = useState(false);
  const [loadingRobot, setLoadingRobot] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [navHistory, setNavHistory] = useState<string[]>([]);
  const [selectedNode, setSelectedNode] = useState<DesktopNode | null>(null);
  const [selectedNodeRobot, setSelectedNodeRobot] = useState<string | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);

  const [subrobotCache, setSubrobotCache] = useState<Record<string, SubrobotEntry>>({});
  const [expandedSubrobots, setExpandedSubrobots] = useState<Record<string, boolean>>({});

  const [promptJob, setPromptJob] = useState<PromptJob | null>(null);
  const [promptState, setPromptState] = useState<PromptState | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mcpStatus, setMcpStatus] = useState<McpStatus>({ running: false, url: null });
  const [toast, setToast] = useState<string | null>(null);

  const [leftWidth, setLeftWidth] = useState(248);
  const [rightWidth, setRightWidth] = useState(364);
  const dragSideRef = useRef<'left' | 'right' | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingJumpLineRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (project) {
          e.preventDefault();
          setPaletteOpen((v) => !v);
        }
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
        setSettingsOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [project]);

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      if (!dragSideRef.current) return;
      if (dragSideRef.current === 'left') {
        setLeftWidth(Math.max(200, Math.min(400, e.clientX)));
      } else if (dragSideRef.current === 'right') {
        setRightWidth(Math.max(280, Math.min(560, window.innerWidth - e.clientX)));
      }
    }
    function onMouseUp() {
      dragSideRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const fetchRobotData = useCallback(
    async (dbPath: string, name: string, snapshot: number | null, logsOverride: string | null) => {
      setLoadingRobot(true);
      setErrorBanner(null);
      try {
        const data = await loadRobot(dbPath, name, snapshot, logsOverride);
        setRobot(data);
        setSubrobotCache((prev) => ({
          ...prev,
          [name.toLowerCase()]: { loading: false, error: null, data }
        }));
        if (pendingJumpLineRef.current) {
          const hit = findNodeByLine(data.tree, pendingJumpLineRef.current);
          if (hit) {
            setSelectedNode(hit);
            setSelectedNodeRobot(data.name);
            setPromptState(null);
            setPromptJob(null);
          }
          pendingJumpLineRef.current = null;
        }
      } catch (err: unknown) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingRobot(false);
      }
    },
    []
  );

  const openDatabase = useCallback(
    async (dbPath: string, customLogsDir?: string | null, preserveRobot?: string | null) => {
      setLoadingProject(true);
      setErrorBanner(null);
      try {
        const logsToUse = customLogsDir === undefined ? logsDirOverride : customLogsDir;
        const proj = await loadProject(dbPath, logsToUse);
        setProject(proj);
        setRecents(
          pushRecent({
            path: proj.db_path,
            label: proj.db_label,
            robots: proj.totals.robots,
            live_errors: proj.totals.live_errors,
            actionable: proj.totals.actionable,
            opened_at: new Date().toISOString()
          })
        );
        setSubrobotCache({});
        setExpandedSubrobots({});
        setSelectedNode(null);
        setSelectedNodeRobot(null);
        setSelectedRuleId(null);
        setPromptState(null);
        setPromptJob(null);
        setNavHistory([]);

        const preferred =
          (preserveRobot &&
            proj.robots.find((r) => r.name.toLowerCase() === preserveRobot.toLowerCase())?.name) ||
          proj.robots[0]?.name ||
          null;
        setSelectedRobotName(preferred);
        setSelectedSnapshot(null);

        if (preferred) {
          await fetchRobotData(proj.db_path, preferred, null, logsToUse);
        } else {
          setRobot(null);
        }
        await watchDatabase(proj.db_path, logsToUse || proj.logs_dir).catch(() => void 0);
      } catch (err: unknown) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingProject(false);
      }
    },
    [fetchRobotData, logsDirOverride]
  );

  useEffect(() => {
    discoverDatabases()
      .then((list) => setDiscovered(list))
      .catch(() => setDiscovered([]));
    mcpServerStatus()
      .then((status) => setMcpStatus(status))
      .catch(() => void 0);
    initialDbPath()
      .then((path) => {
        if (path) {
          void openDatabase(path, null, null);
        }
      })
      .catch(() => void 0);
  }, [openDatabase]);

  useEffect(() => {
    if (!project) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    listenDatabaseChanged(() => {
      if (!active) return;
      void openDatabase(project.db_path, logsDirOverride, selectedRobotName)
        .then(() => {
          showToast('Base de datos actualizada automáticamente');
        })
        .catch(() => void 0);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => void 0);
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [project, logsDirOverride, selectedRobotName, openDatabase, showToast]);

  const handleSelectRobot = useCallback(
    (name: string, pushHistory = false) => {
      if (!project) return;
      if (pushHistory && selectedRobotName && selectedRobotName.toLowerCase() !== name.toLowerCase()) {
        setNavHistory((prev) => [...prev, selectedRobotName]);
      } else if (!pushHistory) {
        setNavHistory([]);
      }
      setSelectedRobotName(name);
      setSelectedSnapshot(null);
      setExpandedSubrobots({});
      setSelectedNode(null);
      setSelectedNodeRobot(null);
      void fetchRobotData(project.db_path, name, null, logsDirOverride);
    },
    [project, selectedRobotName, fetchRobotData, logsDirOverride]
  );

  const handleSelectSnapshot = useCallback(
    (snapId: number) => {
      if (!project || !selectedRobotName) return;
      setSelectedSnapshot(snapId);
      setExpandedSubrobots({});
      setSelectedNode(null);
      setSelectedNodeRobot(null);
      void fetchRobotData(project.db_path, selectedRobotName, snapId, logsDirOverride);
    },
    [project, selectedRobotName, fetchRobotData, logsDirOverride]
  );

  const ensureSubrobotLoaded = useCallback(
    async (subName: string) => {
      if (!project) return;
      const lower = subName.toLowerCase();
      const existing = subrobotCache[lower];
      if (existing && (existing.loading || existing.data)) return;
      setSubrobotCache((prev) => ({
        ...prev,
        [lower]: { loading: true, error: null, data: null }
      }));
      try {
        const data = await loadRobot(project.db_path, subName, null, logsDirOverride);
        setSubrobotCache((prev) => ({
          ...prev,
          [lower]: { loading: false, error: null, data }
        }));
      } catch (err: unknown) {
        setSubrobotCache((prev) => ({
          ...prev,
          [lower]: {
            loading: false,
            error: err instanceof Error ? err.message : String(err),
            data: null
          }
        }));
      }
    },
    [project, subrobotCache, logsDirOverride]
  );

  const handleToggleSubrobot = useCallback(
    (expandKey: string, subName: string) => {
      setExpandedSubrobots((prev) => {
        const next = { ...prev };
        if (next[expandKey]) {
          delete next[expandKey];
        } else {
          next[expandKey] = true;
          void ensureSubrobotLoaded(subName);
        }
        return next;
      });
    },
    [ensureSubrobotLoaded]
  );

  const handleExpandAllSubrobots = useCallback(() => {
    if (!robot) return;
    const refs = collectSubrobotNodes(robot.tree, robot.name);
    const next: Record<string, boolean> = {};
    for (const ref of refs) {
      next[ref.key] = true;
      void ensureSubrobotLoaded(ref.subName);
    }
    setExpandedSubrobots(next);
  }, [robot, ensureSubrobotLoaded]);

  const handleCollapseAllSubrobots = useCallback(() => {
    setExpandedSubrobots({});
  }, []);

  const handleNavBack = useCallback(() => {
    if (!project || navHistory.length === 0) return;
    const prevRobot = navHistory.at(-1);
    if (!prevRobot) return;
    setNavHistory((prev) => prev.slice(0, -1));
    setSelectedRobotName(prevRobot);
    setSelectedSnapshot(null);
    setExpandedSubrobots({});
    void fetchRobotData(project.db_path, prevRobot, null, logsDirOverride);
  }, [project, navHistory, fetchRobotData, logsDirOverride]);

  const runPromptJob = useCallback(
    async (job: PromptJob, includePack: boolean) => {
      if (!project) return;
      setPromptJob(job);
      setPromptState((prev) => ({
        title: job.title,
        filename: job.filename,
        text: prev?.text || '',
        defaultText: prev?.defaultText || '',
        includePack,
        loading: true
      }));
      try {
        const md = await buildPrompt(project.db_path, {
          ...job.request,
          logs_dir: logsDirOverride || project.logs_dir || undefined,
          include_context_pack: includePack
        });
        setPromptState({
          title: job.title,
          filename: job.filename,
          text: md,
          defaultText: md,
          includePack,
          loading: false
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setPromptState(null);
        setErrorBanner(msg);
      }
    },
    [project, logsDirOverride]
  );

  const handleOpenRobotPrompt = useCallback(
    (scopeRobot?: string) => {
      if (!project) return;
      const target = scopeRobot || selectedRobotName || undefined;
      const title = target ? `Prompt: ${target}` : `Prompt: ${project.db_label}`;
      const filename = target ? `prompt_${target}.md` : `prompt_proyecto.md`;
      void runPromptJob(
        {
          title,
          filename,
          request: { scope: 'robot', robot: target }
        },
        promptState?.includePack ?? false
      );
    },
    [project, selectedRobotName, runPromptJob, promptState?.includePack]
  );

  const handleOpenRulePrompt = useCallback(
    (ruleId: string, scopeRobot?: string) => {
      const title = scopeRobot ? `Prompt: ${ruleId} (${scopeRobot})` : `Prompt: ${ruleId}`;
      const filename = `prompt_${ruleId.toLowerCase()}.md`;
      void runPromptJob(
        {
          title,
          filename,
          request: { scope: 'rule', rule_id: ruleId, robot: scopeRobot }
        },
        promptState?.includePack ?? false
      );
    },
    [runPromptJob, promptState?.includePack]
  );

  const handleOpenNodePrompt = useCallback(
    (node: DesktopNode, ownerRobot: string) => {
      void runPromptJob(
        {
          title: `Prompt: ${ownerRobot} [L${node.line}]`,
          filename: `prompt_${ownerRobot}_L${node.line}.md`,
          request: {
            scope: 'node',
            robot: ownerRobot,
            line: node.line,
            command_id: node.id
          }
        },
        promptState?.includePack ?? false
      );
    },
    [runPromptJob, promptState?.includePack]
  );

  const handlePickDb = useCallback(async () => {
    const picked = await pickDbFile();
    if (picked) {
      setLogsDirOverride(null);
      await openDatabase(picked, null, null);
    }
  }, [openDatabase]);

  const handlePickLogsDir = useCallback(async () => {
    const picked = await pickLogsDir();
    if (picked) {
      setLogsDirOverride(picked);
      if (project) {
        await openDatabase(project.db_path, picked, selectedRobotName);
        showToast('Carpeta de logs actualizada');
      }
    }
  }, [project, selectedRobotName, openDatabase, showToast]);

  const handleClearLogsDir = useCallback(async () => {
    setLogsDirOverride(null);
    if (project) {
      await openDatabase(project.db_path, null, selectedRobotName);
      showToast('Logs restaurados a autodetección');
    }
  }, [project, selectedRobotName, openDatabase, showToast]);

  const handleJumpToFlow = useCallback(
    (targetRobot: string, line: string) => {
      setActiveTab('flow');
      if (robot && robot.name.toLowerCase() === targetRobot.toLowerCase()) {
        const hit = findNodeByLine(robot.tree, line);
        if (hit) {
          setSelectedNode(hit);
          setSelectedNodeRobot(robot.name);
          setPromptState(null);
          setPromptJob(null);
        }
      } else {
        pendingJumpLineRef.current = line;
        handleSelectRobot(targetRobot, false);
      }
    },
    [robot, handleSelectRobot]
  );

  const handleToggleMcp = useCallback(
    async (enable: boolean) => {
      try {
        const next = await toggleMcpServer(enable, project?.db_path ?? null, 8765);
        setMcpStatus(next);
        showToast(next.running ? `MCP activo en ${next.url}` : 'Servidor MCP detenido');
      } catch (err: unknown) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    },
    [project?.db_path, showToast]
  );

  const startDrag = (side: 'left' | 'right') => {
    dragSideRef.current = side;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const handleRemoveRecent = (path: string) => setRecents(removeRecent(path));

  const handlePromptCopy = async () => {
    if (!promptState) return;
    try {
      await navigator.clipboard.writeText(promptState.text);
      showToast('Prompt copiado al portapapeles');
    } catch {
      showToast('No se pudo acceder al portapapeles');
    }
  };

  const handlePromptSave = async () => {
    if (!promptState) return;
    try {
      const saved = await saveMarkdown(promptState.filename, promptState.text);
      if (saved) showToast(`Guardado: ${saved}`);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const renderCenterContent = () => {
    if (!project) return null;
    if (activeTab === 'lint') {
      return (
        <LintView
          project={project}
          selectedRobot={selectedRobotName}
          selectedRuleId={selectedRuleId}
          onSelectRule={(ruleId) => setSelectedRuleId(ruleId)}
          onJumpToFlow={handleJumpToFlow}
          onGenerateRulePrompt={handleOpenRulePrompt}
          onGenerateScopePrompt={(scopeRobot) => handleOpenRobotPrompt(scopeRobot)}
        />
      );
    }
    if (!robot) {
      return (
        <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
          {loadingRobot ? 'Cargando robot...' : 'Selecciona un robot en el panel izquierdo.'}
        </div>
      );
    }
    if (activeTab === 'flow') {
      return (
        <FlowView
          project={project}
          robot={robot}
          selectedNodeId={selectedNode?.id ?? null}
          selectedNodeRobot={selectedNodeRobot}
          navBackRobot={navHistory.at(-1) ?? null}
          subrobotCache={subrobotCache}
          expandedSubrobots={expandedSubrobots}
          onSelectNode={(node, owner) => {
            setSelectedNode(node);
            setSelectedNodeRobot(owner);
            setPromptState(null);
            setPromptJob(null);
          }}
          onToggleSubrobot={handleToggleSubrobot}
          onExpandAllSubrobots={handleExpandAllSubrobots}
          onCollapseAllSubrobots={handleCollapseAllSubrobots}
          onOpenSubrobot={(subName) => handleSelectRobot(subName, true)}
          onNavBack={handleNavBack}
          onOpenRobotPrompt={() => handleOpenRobotPrompt(robot.name)}
        />
      );
    }
    if (activeTab === 'errors') {
      return (
        <ErrorsView
          robot={robot}
          logsDir={logsDirOverride || project.logs_dir}
          onPickLogsDir={() => {
            void handlePickLogsDir();
          }}
          onJumpToLine={(line) => handleJumpToFlow(robot.name, line)}
        />
      );
    }
    if (activeTab === 'vars') {
      return <VarsView robot={robot} />;
    }
    return <DiffView dbPath={project.db_path} robot={robot} />;
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      <header className="h-10 shrink-0 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              setProject(null);
              setRobot(null);
              setSelectedRobotName(null);
              setPromptState(null);
              setPromptJob(null);
            }}
            className="btn-press inline-flex items-center gap-2 px-1.5 py-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
            title="Volver al inicio"
          >
            <Bug className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="text-xs font-semibold tracking-tight">rocket_debugger</span>
          </button>

          {project && (
            <>
              <span className="text-[var(--border-strong)] text-xs">/</span>
              <span
                className="text-xs font-mono-code text-[var(--text-secondary)] truncate max-w-[260px]"
                title={project.db_path}
              >
                {project.db_label}
              </span>
              <button
                type="button"
                onClick={() => {
                  void openDatabase(project.db_path, logsDirOverride, selectedRobotName);
                }}
                title="Recargar base de datos"
                className="btn-press p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingProject || loadingRobot ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  void handlePickLogsDir();
                }}
                title={project.logs_dir ? `Logs: ${project.logs_dir}` : 'Seleccionar carpeta de logs'}
                className={`btn-press hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono-code border cursor-pointer ${
                  project.logs_dir
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    : 'border-[var(--warn)]/40 bg-[var(--warn-soft)] text-[var(--warn)]'
                }`}
              >
                <FolderSearch className="w-3 h-3" />
                <span>{project.logs_dir ? 'logs ok' : 'sin logs'}</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {project && (
            <>
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="btn-press inline-flex items-center gap-2 px-2.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--border-strong)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Buscar</span>
                <kbd className="font-mono-code text-[10px] px-1 rounded bg-[var(--bg-elevated)] text-[var(--text-muted)] shrink-0">
                  Ctrl+K
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => handleOpenRobotPrompt(selectedRobotName || undefined)}
                className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--accent-solid)] text-white text-xs font-medium hover:brightness-110 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Prompt (.md)</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            title="Cambiar tema"
            className="btn-press p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Ajustes"
            className="btn-press p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="px-4 py-2 bg-[var(--danger-soft)] border-b border-[var(--danger)]/30 text-xs text-[var(--danger)] flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="btn-press px-2 py-0.5 rounded border border-[var(--danger)]/30 bg-[var(--bg-panel)] text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      <main className="flex-1 min-h-0 flex overflow-hidden">
        {!project ? (
          <div className="flex-1 min-w-0">
            <WelcomeView
              recents={recents}
              discovered={discovered}
              isTauri={isTauri}
              onPickFile={() => {
                void handlePickDb();
              }}
              onOpenPath={(p) => {
                void openDatabase(p, null, null);
              }}
              onRemoveRecent={handleRemoveRecent}
            />
          </div>
        ) : (
          <>
            <div style={{ width: leftWidth }} className="shrink-0 h-full min-w-[200px]">
              <Sidebar
                project={project}
                selectedRobot={selectedRobotName}
                onSelectRobot={(name) => handleSelectRobot(name, false)}
                onPickDb={() => {
                  void handlePickDb();
                }}
              />
            </div>

            <div
              onMouseDown={() => startDrag('left')}
              className="w-1 shrink-0 cursor-col-resize hover:bg-[var(--accent)]/50 transition-colors"
            />

            <section className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
              <div className="h-9 shrink-0 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex items-center justify-between gap-2">
                <div className="flex items-stretch h-full gap-1 overflow-x-auto">
                  {(
                    [
                      { id: 'flow', label: 'Flujo', icon: GitBranch, badge: 0, tone: 'neutral' },
                      {
                        id: 'lint',
                        label: 'Lint',
                        icon: ShieldAlert,
                        badge: project.totals.actionable,
                        tone: 'warn'
                      },
                      {
                        id: 'errors',
                        label: 'Errores',
                        icon: AlertCircle,
                        badge: robot?.stats.live_errors ?? 0,
                        tone: 'danger'
                      },
                      {
                        id: 'vars',
                        label: 'Variables',
                        icon: Variable,
                        badge: robot?.stats.vars ?? 0,
                        tone: 'neutral'
                      },
                      {
                        id: 'diff',
                        label: 'Diff',
                        icon: GitCompare,
                        badge: robot?.versions.length ?? 0,
                        tone: 'neutral'
                      }
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 text-xs border-b-2 cursor-pointer shrink-0 transition-colors ${
                          active
                            ? 'border-[var(--accent)] text-[var(--text-primary)] font-medium'
                            : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{t.label}</span>
                        {t.badge > 0 && (
                          <span className={`font-mono-code text-[11px] ${tabBadgeClass(t.tone)}`}>
                            {t.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {robot && robot.versions.length > 0 && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-[var(--text-muted)] hidden lg:inline">
                      Snapshot
                    </span>
                    <select
                      value={selectedSnapshot ?? robot.snapshot_id}
                      onChange={(e) => handleSelectSnapshot(Number(e.target.value))}
                      className="text-xs font-mono-code px-2 py-0.5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      {robot.versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          v{v.id} · {v.nodes}n
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {renderCenterContent()}
              </div>
            </section>

            <div
              onMouseDown={() => startDrag('right')}
              className="w-1 shrink-0 cursor-col-resize hover:bg-[var(--accent)]/50 transition-colors"
            />

            <div style={{ width: rightWidth }} className="shrink-0 h-full min-w-[280px]">
              <InspectorPanel
                project={project}
                selectedNode={selectedNode}
                selectedNodeRobot={selectedNodeRobot}
                promptState={promptState}
                onPromptChange={(text) =>
                  setPromptState((prev) => (prev ? { ...prev, text } : null))
                }
                onPromptTogglePack={(include) => {
                  if (promptJob) {
                    void runPromptJob(promptJob, include);
                  }
                }}
                onPromptReset={() =>
                  setPromptState((prev) => (prev ? { ...prev, text: prev.defaultText } : null))
                }
                onPromptCopy={() => {
                  void handlePromptCopy();
                }}
                onPromptSave={() => {
                  void handlePromptSave();
                }}
                onPromptClose={() => {
                  setPromptState(null);
                  setPromptJob(null);
                }}
                onBuildNodePrompt={handleOpenNodePrompt}
              />
            </div>
          </>
        )}
      </main>

      {project && (
        <CommandPalette
          open={paletteOpen}
          project={project}
          robot={robot}
          onClose={() => setPaletteOpen(false)}
          onSelectRobot={(name) => {
            setActiveTab('flow');
            handleSelectRobot(name, false);
          }}
          onSelectNode={(node, owner) => {
            setActiveTab('flow');
            setSelectedNode(node);
            setSelectedNodeRobot(owner);
            setPromptState(null);
            setPromptJob(null);
          }}
          onSelectRule={(ruleId) => {
            setActiveTab('lint');
            setSelectedRuleId(ruleId);
          }}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        logsDir={logsDirOverride || project?.logs_dir || null}
        mcpStatus={mcpStatus}
        isTauri={isTauri}
        onClose={() => setSettingsOpen(false)}
        onToggleTheme={toggleTheme}
        onPickLogsDir={() => {
          void handlePickLogsDir();
        }}
        onClearLogsDir={() => {
          void handleClearLogsDir();
        }}
        onToggleMcp={(enable) => {
          void handleToggleMcp(enable);
        }}
      />

      {toast && (
        <div className="toast-surface fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)]">
          {toast}
        </div>
      )}
    </div>
  );
}
