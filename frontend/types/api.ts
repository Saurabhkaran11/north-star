/** The JSON the Python server sends and accepts (northstar/webapi.py). Field names are its own. */

export type ToolKey = "inspector" | "doctor" | "broker";
export type Permission = "data:read" | "data:read_all" | "agent:ask" | "job:cancel" | "metrics:read" | "audit:read";
export type Role = "viewer" | "operator" | "admin";
export type ExecutionState =
  | "received"
  | "running"
  | "awaiting_approval"
  | "succeeded"
  | "failed"
  | "rejected"
  | "cancelled"
  | "interrupted";
export type ExecutionAction = "approve" | "reject" | "cancel";
export type PartKey = "answers" | "speed" | "quality" | "consistency";

export interface TestCase {
  prompt: string;
  runs: number;
  replies: number;
  quality: number | null;
}

export interface Scorecard {
  address: string;
  claim: string;
  test_prompt: string;
  parts: Record<PartKey, number>;
  total: number;
  graded: boolean;
  reason: string;
  runs: number;
  replies: number;
  median_latency_s: number | null;
  notes: string[];
  graded_replies?: number;
  semantic_checked?: boolean;
  cases?: TestCase[];
  flags?: string[];
  correlation_id?: string;
  created_at: string;
}

export interface RegistryEntry {
  name: string;
  address: string;
  creator: string;
  capability: string;
  price: number;
}

export interface PlannedHire {
  name: string;
  address: string;
  creator: string;
  price: number;
  score: number | null;
  why?: string;
  depends_on?: string[];
}

export interface Hire extends PlannedHire {
  status: string;
  delivered: boolean;
  attempts?: number;
  replaces?: string;
}

export interface Job {
  created_at: string;
  need: string;
  budget: number;
  spent: number;
  status?: string;
  hires: Hire[];
  dropped?: string[];
  unmet?: string;
  answer: string;
  owner?: string;
  execution_id?: string;
  correlation_id?: string;
}

export interface InspectorSample {
  label: string;
  hint: string;
  address: string;
  claim: string;
  prompt: string;
}

export interface Snapshot {
  mode: "demo" | "live";
  /** False on a serverless host, which finishes work inside the request that started it. */
  background: boolean;
  /** False where records are lost on a restart. Older servers do not say. */
  persistent?: boolean;
  agents: Partial<Record<ToolKey, string>>;
  samples: { inspector?: InspectorSample[]; doctor?: string; broker?: { need: string; budget: number } };
  scorecards: Record<string, Scorecard>;
  jobs: Job[];
  names: Record<string, string>;
  registry: RegistryEntry[];
  permissions: Permission[];
  roles: Partial<Record<Role, Permission[]>>;
  user: { id: string; role: Role; auth: boolean };
}

export interface ExecutionSummary {
  id: string;
  correlation_id: string;
  agent: string;
  kind: string;
  owner: string;
  state: ExecutionState;
  summary: string;
  error: string;
  created_at: string;
  updated_at: string;
}

export interface Execution extends ExecutionSummary {
  input: string;
  result: string;
}

export interface EventData {
  agent?: string;
  replied?: boolean;
  attempts?: number;
  delivered?: boolean;
  status?: string;
  reason?: string;
  error?: string;
  failed?: string;
  alternative?: string;
  parts?: number;
  total?: number;
  replies?: number;
  runs?: number;
  resumed?: boolean;
  hires?: string[];
  dropped?: number;
  not_used?: string[];
  unmet?: string;
  need?: string;
  budget?: number;
  plan?: PlannedHire[];
  approval_id?: string;
}

export interface ExecutionEvent {
  execution_id: string;
  at: string;
  kind: string;
  data: EventData;
}

export interface LedgerEntry {
  execution_id: string;
  owner: string;
  agent_address: string;
  kind: "reserve" | "commit" | "release";
  amount: number;
  at: string;
}

export interface ExecutionView {
  execution: Execution;
  events: ExecutionEvent[];
  ledger: LedgerEntry[];
  job: Job | null;
  scorecard: Scorecard | null;
  approval: { id: string; asked_at: string; expires_in_s: number } | null;
}

export interface Timing {
  count: number;
  p50_s: number;
  p95_s: number;
  max_s: number;
}

export interface Metrics {
  counters: Record<string, number>;
  timings: Record<string, Timing>;
  agents: Record<string, { requests: number; failed: number; failure_rate: number }>;
  llm: { calls: number; failed: number; input_tokens: number; output_tokens: number; cost_usd: number };
}

export interface AuditEvent {
  at: string;
  actor: string;
  action: string;
  target: string;
  outcome: string;
  correlation_id: string;
}

export interface DeadLetter {
  at: string;
  execution_id: string;
  correlation_id: string;
  agent: string;
  reason: string;
  summary: string;
}

export interface AdminView {
  dead_letters: DeadLetter[];
  ledger: LedgerEntry[];
  settings: {
    storage: "files" | "database";
    grader: string;
    effort: string;
    reply_timeout_s: number;
    model_timeout_s: number;
    model_attempts: number;
    requests_per_minute: number;
    max_budget: number;
    broker_retries: number;
    broker_approval: string;
    approval_lapses_s: number;
  };
}

export interface Health {
  ok: boolean;
  storage: string;
  mode?: "demo" | "live";
  agents?: "ready" | "starting";
}

export interface StartRequest {
  tool: ToolKey;
  text: string;
}
