export interface RuleGuide {
  id: string;
  title: string;
  severity: string;
  kind: string;
  why: string;
  pattern: string;
  solution: string;
}

export interface ProjectTotals {
  robots: number;
  nodes: number;
  live_errors: number;
  actionable: number;
  hygiene: number;
}

export interface DesktopRobotSummary {
  name: string;
  latest_id: number;
  version_count: number;
  latest_at: string;
  description: string;
  node_count: number;
  live_errors: number;
  actionable: number;
  hygiene: number;
  subrobots: string[];
}

export interface DesktopFinding {
  robot: string;
  rule_id: string;
  severity: string;
  kind: string;
  line: string;
  command_id: string | null;
  message: string;
  fix: string;
}

export interface DesktopProject {
  db_path: string;
  db_label: string;
  logs_dir: string | null;
  logs_source: string;
  health_score: number;
  totals: ProjectTotals;
  robots: DesktopRobotSummary[];
  findings: DesktopFinding[];
  guides: Record<string, RuleGuide>;
}

export interface DesktopVersion {
  id: number;
  created_at: string;
  nodes: number;
  bytes: number;
  hash: string;
}

export interface RobotStats {
  commands: number;
  depth: number;
  vars: number;
  modules: number;
  live_errors: number;
  actionable: number;
  hygiene: number;
}

export interface DesktopModule {
  name: string;
  version: string;
  status: string;
}

export interface DesktopVar {
  name: string;
  var_type: string;
  category: string;
  value: string | null;
  default_value: string | null;
  used: boolean;
  constant: boolean;
  disabled: boolean;
  redacted: boolean;
}

export interface DesktopContract {
  peer: string;
  line: string;
  provided: string[];
  missing: string[];
}

export interface DesktopErrorItem {
  line: string;
  command: string;
  message: string;
  occurrences: number;
  signature: string;
  version: number | null;
}

export interface DesktopErrors {
  live: DesktopErrorItem[];
  payload_changed: DesktopErrorItem[];
  historical: DesktopErrorItem[];
  platform: DesktopErrorItem[];
  noise_count: number;
}

export interface NodeFlags {
  stop_onerror: boolean;
  run_onerror: boolean;
  run_when: string;
}

export interface DesktopNode {
  id: string;
  line: string;
  cmd: string;
  group: string;
  option: string;
  module_name: string;
  module_cmd: string;
  subrobot: string;
  desc: string;
  write_var: string;
  params: string;
  parsed_params: unknown;
  flags: NodeFlags;
  has_live_error: boolean;
  finding_rules: string[];
  children: DesktopNode[];
  else_branch: DesktopNode[];
}

export interface DesktopRobot {
  db_path: string;
  db_label: string;
  name: string;
  snapshot_id: number;
  snapshot_at: string;
  description: string;
  versions: DesktopVersion[];
  stats: RobotStats;
  subrobots: string[];
  modules: DesktopModule[];
  vars: DesktopVar[];
  contracts_out: DesktopContract[];
  contracts_in: DesktopContract[];
  errors: DesktopErrors;
  findings: DesktopFinding[];
  tree: DesktopNode[];
  pack_markdown: string;
  pack_tokens: number;
}

export interface DesktopChange {
  kind: 'added' | 'removed' | 'changed';
  id: string;
  line: string;
  command: string;
  before: string | null;
  after: string | null;
}

export interface DesktopDiff {
  robot: string;
  from_id: number;
  to_id: number;
  summary: string;
  changes: DesktopChange[];
}

export interface PromptRequest {
  scope: 'robot' | 'rule' | 'node';
  robot?: string;
  rule_id?: string;
  line?: string;
  command_id?: string;
  logs_dir?: string;
  include_context_pack: boolean;
}

export interface DiscoveredDb {
  path: string;
  label: string;
}

export interface RecentDb {
  path: string;
  label: string;
  robots: number;
  live_errors: number;
  actionable: number;
  opened_at: string;
}

export interface McpStatus {
  running: boolean;
  url: string | null;
}
