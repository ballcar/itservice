export type User = {
  id: number;
  username: string;
  name: string;
  role: string;
  permissions: string[];
};

export type Group = { id: number; name: string; color: string; sort: number };
export type Status = { id: number; name: string; color: string; isProblem: boolean; sort: number };
export type Vendor = { id: number; name: string; contact?: string | null; phone?: string | null; email?: string | null; note?: string | null };
export type Department = { id: number; name: string };
export type Masters = { groups: Group[]; statuses: Status[]; vendors: Vendor[]; departments: Department[] };

export type MaContract = {
  id: number;
  deviceId: number;
  vendorId?: number | null;
  contractNo?: string | null;
  startDate?: string | null;
  endDate: string;
  cost?: number | null;
  coverage?: string | null;
  note?: string | null;
  vendor?: Vendor | null;
  device?: Device;
  daysLeft?: number;
};

export type Device = {
  id: number;
  assetId: string;
  name: string;
  model?: string | null;
  type?: string | null;
  ip?: string | null;
  mac?: string | null;
  site?: string | null;
  location?: string | null;
  owner?: string | null;
  serial?: string | null;
  note?: string | null;
  showOnDash: boolean;
  active: boolean;
  groupId?: number | null;
  statusId?: number | null;
  vendorId?: number | null;
  departmentId?: number | null;
  group?: Group | null;
  status?: Status | null;
  vendor?: Vendor | null;
  department?: Department | null;
  contracts?: MaContract[];
  latestMa?: MaContract | null;
  maDaysLeft?: number | null;
};

export type ChecklistItem = { id: number; label: string; hint?: string | null; sort: number };
export type ChecklistTemplate = { id: number; name: string; period: 'daily' | 'monthly' | 'cctv'; active: boolean; items: ChecklistItem[] };
export type ChecklistResult = { id: number; itemId: number; result: 'pass' | 'fail' | 'na'; note?: string | null };
export type ChecklistRun = {
  id: number;
  templateId: number;
  periodKey: string;
  status: 'draft' | 'submitted' | 'approved' | 'rejected';
  note?: string | null;
  rejectReason?: string | null;
  results: ChecklistResult[];
  user?: { name: string };
  approvedBy?: { name: string } | null;
};
export type RunSummary = {
  id: number;
  templateId: number;
  templateName: string;
  period: string;
  periodKey: string;
  status: string;
  userName: string;
  approverName: string | null;
  approvedAt: string | null;
  rejectReason: string | null;
  note: string | null;
  passCount: number;
  failCount: number;
  naCount: number;
};

export type Incident = {
  id: number;
  title: string;
  deviceId?: number | null;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'resolved' | 'closed';
  detail?: string | null;
  resolution?: string | null;
  occurredAt: string;
  resolvedAt?: string | null;
  device?: { name: string; assetId: string } | null;
  reportedBy?: { name: string } | null;
};

export type PmPlan = {
  id: number;
  title: string;
  deviceId?: number | null;
  frequency: 'monthly' | 'quarterly' | 'halfyear' | 'yearly';
  nextDue: string;
  lastDone?: string | null;
  assignee?: string | null;
  checklist?: string | null;
  active: boolean;
  device?: { name: string; assetId: string } | null;
  daysLeft: number;
};

export type KpiRow = {
  id: number;
  name: string;
  unit?: string | null;
  target: number;
  direction: 'gte' | 'lte';
  value: number | null;
  note?: string | null;
  passed: boolean | null;
};

export type ProjectTask = { id: number; title: string; done: boolean; dueDate?: string | null; assignee?: string | null; sort: number };
export type Project = {
  id: number;
  name: string;
  detail?: string | null;
  status: 'planning' | 'running' | 'hold' | 'done' | 'cancelled';
  progress: number;
  startDate?: string | null;
  dueDate?: string | null;
  budget?: number | null;
  ownerId?: number | null;
  owner?: { name: string } | null;
  tasks: ProjectTask[];
  daysLeft: number | null;
  taskDone: number;
  taskTotal: number;
};

export type ChannelField = { key: string; label: string; type?: string; hint?: string; required?: boolean };
export type ChannelMeta = { type: string; label: string; fields: ChannelField[]; note?: string };
export type EventDef = { key: string; label: string; group: string; supportsLead?: boolean; vars: string[]; defaultTemplate: string };
export type NotifyChannel = { id: number; name: string; type: string; enabled: boolean; config: Record<string, unknown> };
export type NotifyRule = {
  id: number;
  name: string;
  event: string;
  enabled: boolean;
  channelIds: number[];
  leadDays: number[];
  minSeverity?: string | null;
  template?: string | null;
  quietStart?: string | null;
  quietEnd?: string | null;
};
export type NotifyLog = {
  id: number;
  event: string;
  title: string;
  body: string;
  status: 'sent' | 'failed' | 'skipped';
  error?: string | null;
  sentAt: string;
  channel?: { name: string; type: string } | null;
  rule?: { name: string } | null;
};
export type Reminder = {
  id: number;
  title: string;
  detail?: string | null;
  remindAt: string;
  leadMin: number;
  channelIds: string;
  repeat?: string | null;
  done: boolean;
  sentAt?: string | null;
};

export type Dashboard = {
  periodKey: string;
  cards: {
    devices: number;
    incidentsThisMonth: number;
    maExpired: number;
    maSoon: number;
    maOk: number;
    kpiPass: number;
    kpiTotal: number;
    problemDevices: number;
    openIncidents: number;
  };
  maAlerts: { id: number; deviceName: string; assetId: string; endDate: string; vendor: string | null; daysLeft: number }[];
  byCategory: Record<string, number>;
  byGroup: Record<string, number>;
  byType: Record<string, number>;
  kpi: { pass: number; fail: number; noData: number };
  problemDevices: { id: number; assetId: string; name: string; status: string; color: string }[];
  openIncidents: { id: number; title: string; severity: string; status: string; device: string | null; occurredAt: string }[];
  pmDue: { id: number; title: string; device: string | null; nextDue: string; daysLeft: number }[];
};

export type AuditRow = {
  id: number;
  userName: string;
  action: string;
  entity: string;
  entityId?: string | null;
  detail?: string | null;
  ip?: string | null;
  at: string;
};
