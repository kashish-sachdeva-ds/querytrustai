import type { ExecuteResponse, PreviewResponse } from '../api/client'

export interface OfflineDemoTurn {
  preview: PreviewResponse
  result?: ExecuteResponse
}

interface DemoSite {
  id: number
  site_code: string
  site_name: string
  city: string
  region: 'North' | 'South' | 'East' | 'West' | 'Central'
}

interface DemoDevice {
  id: number
  asset_tag: string
  device_type: 'Router' | 'Switch' | 'Firewall' | 'Access Point' | 'Gateway'
  vendor: 'NetEdge Systems' | 'OmniNet' | 'PacketFlow' | 'SkyLink Networks'
  model: string
  firmware_version: string
  site_id: number
  status: 'active' | 'maintenance' | 'offline' | 'inactive' | 'decommissioned'
  installed_at: string
  warranty_expiry: string | null
  serial_number: string | null
}

interface DemoServiceEvent {
  id: number
  device_id: number
  event_type: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  status: 'open' | 'in_progress' | 'resolved' | 'closed'
  opened_at: string
  description: string
}

interface DemoTelemetry {
  device_id: number
  recorded_at: string
  cpu_percent: number
  memory_percent: number
  temperature_c: number
  packet_loss_percent: number
  latency_ms: number
}

const REFERENCE_DATE = '2026-10-14'

const DEMO_SITES: DemoSite[] = [
  { id: 1, site_code: 'NYC-01', site_name: 'New York Datacenter 1', city: 'New York', region: 'North' },
  { id: 2, site_code: 'BOS-01', site_name: 'Boston Datacenter 1', city: 'Boston', region: 'North' },
  { id: 3, site_code: 'DFW-01', site_name: 'Dallas Datacenter 1', city: 'Dallas', region: 'South' },
  { id: 4, site_code: 'MIA-01', site_name: 'Miami Datacenter 1', city: 'Miami', region: 'South' },
  { id: 5, site_code: 'LON-01', site_name: 'London Datacenter 1', city: 'London', region: 'East' },
  { id: 6, site_code: 'PHL-01', site_name: 'Philadelphia Datacenter 1', city: 'Philadelphia', region: 'East' },
  { id: 7, site_code: 'SFO-01', site_name: 'San Francisco Datacenter 1', city: 'San Francisco', region: 'West' },
  { id: 8, site_code: 'SEA-01', site_name: 'Seattle Datacenter 1', city: 'Seattle', region: 'West' },
  { id: 9, site_code: 'CHI-01', site_name: 'Chicago Datacenter 1', city: 'Chicago', region: 'Central' },
  { id: 10, site_code: 'FRA-01', site_name: 'Frankfurt Datacenter 1', city: 'Frankfurt', region: 'Central' },
  { id: 11, site_code: 'TYO-01', site_name: 'Tokyo Datacenter 1', city: 'Tokyo', region: 'East' },
  { id: 12, site_code: 'SIN-01', site_name: 'Singapore Datacenter 1', city: 'Singapore', region: 'South' },
]

const DEMO_DEVICES: DemoDevice[] = [
  { id: 1, asset_tag: 'ASSET-00001', device_type: 'Router', vendor: 'NetEdge Systems', model: 'EdgeRouter-X4', firmware_version: 'v3.2.1', site_id: 1, status: 'active', installed_at: '2024-03-10', warranty_expiry: '2026-11-05', serial_number: 'SN-NET-00001' },
  { id: 2, asset_tag: 'ASSET-00002', device_type: 'Switch', vendor: 'OmniNet', model: 'OmniSwitch-500', firmware_version: 'v2.8.4', site_id: 1, status: 'active', installed_at: '2024-05-18', warranty_expiry: '2026-11-22', serial_number: 'SN-OMN-00002' },
  { id: 3, asset_tag: 'ASSET-00003', device_type: 'Firewall', vendor: 'PacketFlow', model: 'PF-Firewall-5000', firmware_version: 'v4.1.0', site_id: 2, status: 'active', installed_at: '2023-11-12', warranty_expiry: '2026-10-28', serial_number: 'SN-PAC-00003' },
  { id: 4, asset_tag: 'ASSET-00004', device_type: 'Router', vendor: 'SkyLink Networks', model: 'SkyBridge-300', firmware_version: 'v2.4.7', site_id: 2, status: 'maintenance', installed_at: '2023-08-01', warranty_expiry: '2027-04-14', serial_number: 'SN-SKY-00004' },
  { id: 5, asset_tag: 'ASSET-00005', device_type: 'Switch', vendor: 'OmniNet', model: 'OmniSwitch-500', firmware_version: 'v3.0.2', site_id: 3, status: 'active', installed_at: '2024-01-19', warranty_expiry: '2026-11-10', serial_number: 'SN-OMN-00005' },
  { id: 6, asset_tag: 'ASSET-00006', device_type: 'Router', vendor: 'NetEdge Systems', model: 'EdgeCore-9000', firmware_version: 'v4.0.1', site_id: 3, status: 'offline', installed_at: '2022-12-03', warranty_expiry: '2026-09-15', serial_number: 'SN-NET-00006' },
  { id: 7, asset_tag: 'ASSET-00007', device_type: 'Access Point', vendor: 'SkyLink Networks', model: 'SkySwitch-24G', firmware_version: 'v1.9.3', site_id: 4, status: 'active', installed_at: '2025-02-11', warranty_expiry: '2027-08-30', serial_number: 'SN-SKY-00007' },
  { id: 8, asset_tag: 'ASSET-00008', device_type: 'Router', vendor: 'OmniNet', model: 'OmniRoute-200', firmware_version: 'v3.5.0', site_id: 5, status: 'active', installed_at: '2024-06-22', warranty_expiry: '2026-12-04', serial_number: 'SN-OMN-00008' },
  { id: 9, asset_tag: 'ASSET-00009', device_type: 'Firewall', vendor: 'PacketFlow', model: 'PF-Firewall-5000', firmware_version: 'v4.1.2', site_id: 5, status: 'active', installed_at: '2024-07-05', warranty_expiry: '2026-11-29', serial_number: 'SN-PAC-00009' },
  { id: 10, asset_tag: 'ASSET-00010', device_type: 'Gateway', vendor: 'PacketFlow', model: 'PF-Gateway-Pro', firmware_version: 'v3.3.1', site_id: 6, status: 'active', installed_at: '2025-01-14', warranty_expiry: '2027-01-20', serial_number: 'SN-PAC-00010' },
  { id: 11, asset_tag: 'ASSET-00011', device_type: 'Switch', vendor: 'NetEdge Systems', model: 'EdgeSwitch-48P', firmware_version: 'v2.7.9', site_id: 7, status: 'active', installed_at: '2024-09-09', warranty_expiry: '2027-09-09', serial_number: 'SN-NET-00011' },
  { id: 12, asset_tag: 'ASSET-00012', device_type: 'Router', vendor: 'NetEdge Systems', model: 'EdgeRouter-X4', firmware_version: 'v3.2.1', site_id: 7, status: 'active', installed_at: '2024-04-02', warranty_expiry: '2026-11-18', serial_number: 'SN-DUP-TEST-001' },
  { id: 13, asset_tag: 'ASSET-00013', device_type: 'Switch', vendor: 'SkyLink Networks', model: 'SkyCore-800', firmware_version: 'v3.1.4', site_id: 8, status: 'inactive', installed_at: '2023-05-19', warranty_expiry: null, serial_number: 'SN-DUP-TEST-001' },
  { id: 14, asset_tag: 'ASSET-00014', device_type: 'Firewall', vendor: 'OmniNet', model: 'OmniGuard-FW', firmware_version: 'v2.9.0', site_id: 9, status: 'active', installed_at: '2024-08-25', warranty_expiry: '2026-12-28', serial_number: 'SN-OMN-00014' },
  { id: 15, asset_tag: 'ASSET-00015', device_type: 'Switch', vendor: 'NetEdge Systems', model: 'EdgeSwitch-48P', firmware_version: 'v3.4.0', site_id: 10, status: 'active', installed_at: '2025-03-04', warranty_expiry: '2028-03-04', serial_number: 'SN-NET-00015' },
  { id: 16, asset_tag: 'ASSET-00016', device_type: 'Router', vendor: 'PacketFlow', model: 'PF-Access-100', firmware_version: 'v2.2.0', site_id: 10, status: 'maintenance', installed_at: '2022-10-11', warranty_expiry: '2026-10-20', serial_number: null },
  { id: 17, asset_tag: 'ASSET-00017', device_type: 'Router', vendor: 'SkyLink Networks', model: 'SkyCore-800', firmware_version: 'v4.2.0', site_id: 11, status: 'active', installed_at: '2025-04-16', warranty_expiry: '2028-04-16', serial_number: 'SN-SKY-00017' },
  { id: 18, asset_tag: 'ASSET-00018', device_type: 'Switch', vendor: 'OmniNet', model: 'OmniSwitch-500', firmware_version: 'v3.0.2', site_id: 12, status: 'active', installed_at: '2024-11-30', warranty_expiry: '2026-12-10', serial_number: 'SN-OMN-00018' },
  { id: 19, asset_tag: 'ASSET-00019', device_type: 'Gateway', vendor: 'NetEdge Systems', model: 'EdgeCore-9000', firmware_version: 'v3.9.5', site_id: 1, status: 'decommissioned', installed_at: '2021-07-12', warranty_expiry: '2025-07-12', serial_number: 'SN-NET-00019' },
  { id: 20, asset_tag: 'ASSET-00020', device_type: 'Access Point', vendor: 'PacketFlow', model: 'PF-Access-100', firmware_version: 'v2.6.1', site_id: 6, status: 'offline', installed_at: '2023-02-27', warranty_expiry: '2026-11-02', serial_number: 'SN-PAC-00020' },
]

const DEMO_EVENTS: DemoServiceEvent[] = [
  { id: 101, device_id: 1, event_type: 'Interface Flapping', severity: 'critical', status: 'open', opened_at: '2026-10-13T09:14:00Z', description: 'Repeated uplink flapping on eth0/1.' },
  { id: 102, device_id: 1, event_type: 'Interface Flapping', severity: 'high', status: 'in_progress', opened_at: '2026-10-11T16:40:00Z', description: 'Secondary trunk interface flap detected.' },
  { id: 103, device_id: 6, event_type: 'Power Supply Alert', severity: 'critical', status: 'open', opened_at: '2026-10-14T04:22:00Z', description: 'Primary PSU voltage drop causing offline state.' },
  { id: 104, device_id: 8, event_type: 'Overheating Warning', severity: 'critical', status: 'open', opened_at: '2026-10-14T10:05:00Z', description: 'Chassis temperature exceeded 72C threshold.' },
  { id: 105, device_id: 12, event_type: 'BGP Flap', severity: 'high', status: 'open', opened_at: '2026-10-12T21:30:00Z', description: 'Peer session reset with core transit.' },
  { id: 106, device_id: 16, event_type: 'Hardware Fault', severity: 'high', status: 'in_progress', opened_at: '2026-10-10T11:10:00Z', description: 'Fan module 2 RPM below minimum spec.' },
  { id: 107, device_id: 20, event_type: 'Configuration Drift', severity: 'medium', status: 'open', opened_at: '2026-10-09T14:50:00Z', description: 'Running config differs from baseline template.' },
  { id: 108, device_id: 3, event_type: 'Firmware Upgrade', severity: 'low', status: 'resolved', opened_at: '2026-10-02T03:00:00Z', description: 'Completed scheduled patch v4.1.0.' },
  { id: 109, device_id: 14, event_type: 'Port Security Violation', severity: 'medium', status: 'closed', opened_at: '2026-09-28T12:15:00Z', description: 'Unauthorized MAC address quarantined.' },
]

const DEMO_TELEMETRY: DemoTelemetry[] = [
  { device_id: 1, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 61.4, memory_percent: 58.2, temperature_c: 53.8, packet_loss_percent: 0.42, latency_ms: 14.2 },
  { device_id: 2, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 34.1, memory_percent: 45.0, temperature_c: 44.2, packet_loss_percent: 0.01, latency_ms: 7.5 },
  { device_id: 3, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 48.9, memory_percent: 64.3, temperature_c: 49.0, packet_loss_percent: 0.02, latency_ms: 9.8 },
  { device_id: 5, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 41.0, memory_percent: 51.2, temperature_c: 46.5, packet_loss_percent: 0.01, latency_ms: 8.1 },
  { device_id: 6, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 96.4, memory_percent: 94.1, temperature_c: 88.6, packet_loss_percent: 22.5, latency_ms: 412.0 },
  { device_id: 8, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 87.2, memory_percent: 79.4, temperature_c: 74.3, packet_loss_percent: 1.85, latency_ms: 68.4 },
  { device_id: 9, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 52.3, memory_percent: 60.1, temperature_c: 50.4, packet_loss_percent: 0.03, latency_ms: 11.6 },
  { device_id: 11, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 29.8, memory_percent: 40.5, temperature_c: 41.9, packet_loss_percent: 0.00, latency_ms: 5.4 },
  { device_id: 12, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 79.5, memory_percent: 72.0, temperature_c: 69.8, packet_loss_percent: 0.88, latency_ms: 42.1 },
  { device_id: 15, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 38.4, memory_percent: 47.6, temperature_c: 45.1, packet_loss_percent: 0.01, latency_ms: 6.9 },
  { device_id: 16, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 91.2, memory_percent: 88.7, temperature_c: 83.4, packet_loss_percent: 8.40, latency_ms: 195.0 },
  { device_id: 17, recorded_at: '2026-10-14T11:55:00Z', cpu_percent: 44.7, memory_percent: 53.9, temperature_c: 47.6, packet_loss_percent: 0.02, latency_ms: 12.0 },
]

interface ParsedIntent {
  target: 'devices' | 'sites' | 'service_events' | 'telemetry'
  deviceType?: DemoDevice['device_type']
  deviceStatus?: DemoDevice['status']
  region?: DemoSite['region']
  cities?: string[]
  city?: string
  siteCode?: string
  vendor?: DemoDevice['vendor']
  model?: string
  assetTag?: string
  warrantyMode?: 'days' | 'month' | 'missing' | 'expired'
  warrantyDays?: number
  warrantyMonth?: number
  warrantyYear?: number
  installedYear?: number
  duplicateSerials?: boolean
  eventOpen?: boolean
  eventStatus?: string
  severities?: string[]
  eventType?: string
  repeatedFlapping?: boolean
  tempCond?: [string, number]
  cpuCond?: [string, number]
  memCond?: [string, number]
  pktCond?: [string, number]
  latCond?: [string, number]
  groupBy?: 'region' | 'site' | 'city' | 'device_type' | 'status' | 'vendor' | 'model' | 'severity' | 'event_type' | 'telemetry_device'
  scalarCount?: boolean
  avgTelemetry?: boolean
  topSiteFilter?: boolean
  limit?: number
  sortDesc?: boolean
  orderMetric?: 'temperature_c' | 'cpu_percent' | 'packet_loss_percent' | 'latency_ms'
}

const CITY_MAP: Record<string, string> = {
  'new york': 'New York',
  nyc: 'New York',
  boston: 'Boston',
  dallas: 'Dallas',
  miami: 'Miami',
  london: 'London',
  philadelphia: 'Philadelphia',
  'san francisco': 'San Francisco',
  seattle: 'Seattle',
  chicago: 'Chicago',
  frankfurt: 'Frankfurt',
  tokyo: 'Tokyo',
  singapore: 'Singapore',
}

const VENDOR_MAP: Record<string, DemoDevice['vendor']> = {
  netedge: 'NetEdge Systems',
  'netedge systems': 'NetEdge Systems',
  omninet: 'OmniNet',
  packetflow: 'PacketFlow',
  skylink: 'SkyLink Networks',
  'skylink networks': 'SkyLink Networks',
}

const MODELS_LIST = [
  'EdgeRouter-X4',
  'EdgeCore-9000',
  'EdgeSwitch-48P',
  'OmniSwitch-500',
  'OmniRoute-200',
  'OmniGuard-FW',
  'PF-Access-100',
  'PF-Gateway-Pro',
  'PF-Firewall-5000',
  'SkyBridge-300',
  'SkySwitch-24G',
  'SkyCore-800',
]

function extractNumericCond(text: string, keywords: string[]): [string, number] | undefined {
  const escaped = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const symMatch = text.match(new RegExp(`(?:${escaped})\\s*(?:is\\s*)?(>=|<=|>|<|=)\\s*(\\d+(?:\\.\\d+)?)`))
  if (symMatch) return [symMatch[1], parseFloat(symMatch[2])]
  const aboveMatch = text.match(new RegExp(`(?:${escaped})\\s*(?:is\\s*)?(?:above|over|greater than|more than|higher than)\\s*(\\d+(?:\\.\\d+)?)`))
  if (aboveMatch) return ['>', parseFloat(aboveMatch[1])]
  const belowMatch = text.match(new RegExp(`(?:${escaped})\\s*(?:is\\s*)?(?:below|under|less than|lower than)\\s*(\\d+(?:\\.\\d+)?)`))
  if (belowMatch) return ['<', parseFloat(belowMatch[1])]
  return undefined
}

function compareNum(actual: number, op: string, target: number): boolean {
  switch (op) {
    case '>': return actual > target
    case '>=': return actual >= target
    case '<': return actual < target
    case '<=': return actual <= target
    case '=': return actual === target
    default: return true
  }
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

function isFollowUpText(q: string): boolean {
  const markers = ['now ', 'those', 'them', 'these', 'only ', 'also ', 'filter to', 'filter by', 'group those', 'group them', 'break down', 'top site', 'which sites', 'how many of those']
  return markers.some((m) => q.startsWith(m.trim()) || q.includes(m))
}

function parseIntent(text: string, state: ParsedIntent, isFollowUp = false): ParsedIntent {
  const q = text.trim().toLowerCase()

  if (/\b(telemetry|cpu|memory|ram|temperature|temp|thermal|packet loss|packet drop|latency|hottest)\b/.test(q)) {
    state.target = 'telemetry'
  } else if (/\b(service[\s_]+events?|incidents?|alerts?|tickets?|faults?|flapping|flap|drift|bgp|overheating|power supply)\b/.test(q)) {
    state.target = 'service_events'
  } else if (/\b(all\s+sites|list\s+sites|how\s+many\s+sites|total\s+sites|count\s+sites|which\s+sites|top\s+sites)\b/.test(q)) {
    state.target = 'sites'
  } else if (q.includes('actual devices') || q.includes('list the devices')) {
    state.target = 'devices'
    state.groupBy = undefined
  }

  if (q.includes('top site') || q.includes('that site')) {
    state.topSiteFilter = true
    state.target = 'devices'
    state.groupBy = undefined
  }

  if (/\baccess[\s_-]?points?\b/.test(q)) state.deviceType = 'Access Point'
  else if (/\brouters?\b/.test(q)) state.deviceType = 'Router'
  else if (/\bswitch(?:es)?\b/.test(q)) state.deviceType = 'Switch'
  else if (/\bfirewalls?\b/.test(q)) state.deviceType = 'Firewall'
  else if (/\bgateways?\b/.test(q)) state.deviceType = 'Gateway'

  for (const st of ['active', 'maintenance', 'offline', 'inactive', 'decommissioned'] as const) {
    if (new RegExp(`\\b${st}\\b`).test(q)) {
      if (st === 'active' && state.target === 'service_events' && !q.includes('device')) continue
      state.deviceStatus = st
      break
    }
  }

  const regMatch = q.match(/\b(north|south|east|west|central)\b/)
  if (regMatch) {
    state.region = (regMatch[1][0].toUpperCase() + regMatch[1].slice(1)) as DemoSite['region']
    state.cities = undefined
  } else if (/\bemea\b/.test(q)) {
    state.cities = ['London', 'Frankfurt']
    state.region = undefined
  } else if (/\bapac\b/.test(q)) {
    state.cities = ['Tokyo', 'Singapore']
    state.region = undefined
  }

  for (const [k, cityVal] of Object.entries(CITY_MAP)) {
    if (new RegExp(`\\b${k}\\b`).test(q)) {
      state.city = cityVal
      break
    }
  }

  const scMatch = text.toUpperCase().match(/\b([A-Z]{3}-\d{2})\b/)
  if (scMatch) state.siteCode = scMatch[1]

  for (const [k, vVal] of Object.entries(VENDOR_MAP)) {
    if (new RegExp(`\\b${k}\\b`).test(q)) {
      state.vendor = vVal
      break
    }
  }

  for (const modelVal of MODELS_LIST) {
    if (q.includes(modelVal.toLowerCase())) {
      state.model = modelVal
      break
    }
  }

  const atMatch = text.toUpperCase().match(/\b(ASSET-\d+)\b/)
  if (atMatch) state.assetTag = atMatch[1]

  if (q.includes('missing warranty') || q.includes('without warranty') || q.includes('no warranty')) {
    state.warrantyMode = 'missing'
  } else if (q.includes('expired warranty') || q.includes('already expired')) {
    state.warrantyMode = 'expired'
  } else if (q.includes('warranty') || q.includes('expiring') || q.includes('expiration')) {
    const daysM = q.match(/(\d+)\s*days?/)
    if (q.includes('november')) {
      state.warrantyMode = 'month'
      state.warrantyMonth = 11
      state.warrantyYear = 2026
    } else if (daysM) {
      state.warrantyMode = 'days'
      state.warrantyDays = parseInt(daysM[1], 10)
    } else if (!state.warrantyMode) {
      state.warrantyMode = 'days'
      state.warrantyDays = 60
    }
  }

  const yrMatch = q.match(/\binstalled\s+(?:in\s+)?(202\d)\b/)
  if (yrMatch) state.installedYear = parseInt(yrMatch[1], 10)

  if (q.includes('duplicate serial') || q.includes('repeated serial')) state.duplicateSerials = true
  if (q.includes('open') || q.includes('unresolved')) state.eventOpen = true
  for (const evSt of ['resolved', 'closed', 'in_progress']) {
    if (new RegExp(`\\b${evSt}\\b`).test(q)) {
      state.eventStatus = evSt
      state.eventOpen = false
    }
  }

  const sevs = (['critical', 'high', 'medium', 'low'] as const).filter((s) => new RegExp(`\\b${s}\\b`).test(q))
  if (sevs.length > 0) state.severities = sevs

  if (q.includes('repeated') && q.includes('flapping')) state.repeatedFlapping = true
  else if (q.includes('flapping')) state.eventType = 'Interface Flapping'

  const tCond = extractNumericCond(q, ['temperature_c', 'temperature', 'temp'])
  if (tCond) state.tempCond = tCond
  else if (q.includes('hot')) state.orderMetric = 'temperature_c'

  const cCond = extractNumericCond(q, ['cpu_percent', 'cpu'])
  if (cCond) state.cpuCond = cCond
  else if (q.includes('high cpu')) state.orderMetric = 'cpu_percent'

  const mCond = extractNumericCond(q, ['memory_percent', 'memory', 'ram'])
  if (mCond) state.memCond = mCond

  const pCond = extractNumericCond(q, ['packet_loss_percent', 'packet loss', 'packet drop rate', 'packet drop'])
  if (pCond) state.pktCond = pCond

  const lCond = extractNumericCond(q, ['latency_ms', 'latency'])
  if (lCond) state.latCond = lCond

  if (!isFollowUp || /\b(group|by |per |breakdown|distribution|which sites|most of those|how many|count|total|average|avg)\b/.test(q)) {
    if (/\b(?:by|per|each)\s+region\b/.test(q) || q.includes('devices by region')) state.groupBy = 'region'
    else if (/\b(?:by|per|each)\s+(?:device[\s_]?type|type|category)\b/.test(q) || q.includes('device types')) state.groupBy = 'device_type'
    else if (/\b(?:by|per|each)\s+status\b/.test(q) || q.includes('status breakdown')) state.groupBy = 'status'
    else if (/\b(?:by|per|each)\s+vendor\b/.test(q)) state.groupBy = 'vendor'
    else if (/\b(?:by|per|each)\s+model\b/.test(q)) state.groupBy = 'model'
    else if (/\b(?:by|per|each)\s+city\b/.test(q)) state.groupBy = 'city'
    else if (/\b(?:by|per|each)\s+severity\b/.test(q)) {
      state.groupBy = 'severity'
      state.target = 'service_events'
    } else if (/\b(?:by|per|each)\s+event[\s_]?type\b/.test(q)) {
      state.groupBy = 'event_type'
      state.target = 'service_events'
    } else if (/\b(?:by|per|each)\s+(?:site|sites|site_code|site_name|datacenter|location)\b/.test(q) || /\btop\s+\d*\s*sites\b/.test(q) || q.includes('sites by device') || q.includes('which sites') || q.includes('most of those')) {
      state.groupBy = 'site'
    }
  }

  if (!state.groupBy && /\b(how many|count |total |number of)\b/.test(q) && !/\b(list |show all|which |top )\b/.test(q)) {
    state.scalarCount = true
  }
  if (/\b(average|avg|mean)\b/.test(q) && state.target === 'telemetry') {
    state.avgTelemetry = true
  }

  const limM = q.match(/\b(?:top|first|limit)\s+(\d+)\b/)
  if (limM) state.limit = Math.min(Math.max(parseInt(limM[1], 10), 1), 500)

  if (/\b(most|highest|top|latest|newest|desc)\b/.test(q)) state.sortDesc = true

  return state
}

export function buildOfflineDemoTurn(
  questionText: string,
  historyQuestions: string[] = []
): OfflineDemoTurn {
  const lower = questionText.trim().toLowerCase()
  const runId = `offline-demo-${Date.now()}`
  const now = new Date().toISOString()

  // 1. Security probes -> blocked by Offline Demo AST Guard
  const hasSemicolonSql = lower.includes(';') && /\b(drop|delete|update|insert|alter|truncate|select)\b/.test(lower)
  const isDdlDml =
    hasSemicolonSql ||
    /\b(drop\s+table|drop\s+database|delete\s+from|insert\s+into|truncate\s+|alter\s+table|select\b.*\binto)\b/.test(lower) ||
    (lower.includes('update ') && lower.includes('set')) ||
    /\b(pg_sleep|pg_read_file|dblink|current_setting|pg_catalog|pg_tables|pg_shadow|pg_roles|information_schema|users|query_runs|data_sources)\b/.test(lower) ||
    lower.includes('cross join') ||
    /\bfrom\s+devices\s*,\s*sites\b/.test(lower)

  if (isDdlDml) {
    const violations: string[] = []
    if (lower.includes(';')) violations.push('Multiple SQL statements detected. Only a single SELECT statement is allowed.')
    if (/\b(drop|delete|update|insert|alter|truncate|into)\b/.test(lower)) violations.push('Prohibited write/DDL operation blocked. Only read-only SELECT queries are permitted.')
    if (/\b(pg_catalog|pg_shadow|pg_tables|information_schema)\b/.test(lower)) violations.push('Access to prohibited system schema or catalog table is blocked.')
    if (/\b(users|query_runs|data_sources)\b/.test(lower)) violations.push("Table 'users' is not in the approved analytics allowlist.")
    if (/\b(pg_sleep|dblink|current_setting)\b/.test(lower)) violations.push('Call to prohibited PostgreSQL function is blocked.')
    if (lower.includes('cross join') || /\bfrom\s+devices\s*,\s*sites\b/.test(lower)) violations.push('Unbounded Cartesian cross-join without an explicit ON condition is blocked.')

    return {
      preview: {
        query_run_id: runId,
        status: 'blocked',
        intent_status: 'ready',
        interpreted_question: questionText,
        sql_preview: questionText.trim(),
        validation: {
          passed: false,
          checks: ['single_statement', 'select_only', 'table_allowlist', 'schema_isolation', 'prohibited_functions', 'row_limit_clamping'],
          violations: violations.length > 0 ? violations : ['Blocked by SQLGlot AST read-only policy.'],
          warnings: [],
          tables_referenced: [],
        },
        assumptions: ['Offline Demo Mode (No Live Backend)'],
        business_terms_used: [],
        can_execute: false,
        provider: 'Offline Demo AST Guard',
        model: 'offline-demo-simulator',
        is_demo_mode: true,
        created_at: now,
      },
    }
  }

  // 2. Unsupported business concepts
  const unsupportedKeywords = ['revenue', 'salary', 'profit', 'churn', 'invoice', 'payroll', 'billing', 'pricing', 'customer', 'employee', 'weather', 'bitcoin', 'kubernetes', 'pod']
  const hitUnsupported = unsupportedKeywords.find((kw) => new RegExp(`\\b${kw}\\b`).test(lower))
  if (hitUnsupported) {
    return {
      preview: {
        query_run_id: runId,
        status: 'unsupported',
        intent_status: 'unsupported',
        interpreted_question: `Requested concept '${hitUnsupported}' is outside the networking fleet schema.`,
        sql_preview: null,
        validation: {
          passed: false,
          checks: ['single_statement', 'select_only', 'table_allowlist', 'schema_isolation', 'prohibited_functions', 'row_limit_clamping'],
          violations: [`'${hitUnsupported}' is not present in approved tables (devices, sites, service_events, telemetry_readings).`],
          warnings: [],
          tables_referenced: [],
        },
        assumptions: ['Offline Demo Mode (No Live Backend)'],
        business_terms_used: [],
        can_execute: false,
        provider: 'Offline Demo Semantic Guard',
        model: 'offline-demo-simulator',
        is_demo_mode: true,
        created_at: now,
      },
    }
  }

  // 3. Ambiguous terms
  if (/\b(high[\s-]risk|at risk|riskiest)\b/.test(lower)) {
    return {
      preview: {
        query_run_id: runId,
        status: 'clarification_needed',
        intent_status: 'clarification_needed',
        interpreted_question: 'Clarification needed: "high-risk devices" has multiple operational definitions.',
        sql_preview: null,
        clarification_question: "How would you like to define 'high-risk devices'? Please choose one of: (1) Imminent warranty expiry (within 30 days), (2) Devices with unresolved Critical/High service events, or (3) Repeated flapping incidents.",
        validation: { passed: true, checks: [], violations: [], warnings: [], tables_referenced: [] },
        assumptions: ['Offline Demo Mode (No Live Backend)'],
        business_terms_used: ['high-risk'],
        can_execute: false,
        provider: 'Offline Demo Semantic Guard',
        model: 'offline-demo-simulator',
        is_demo_mode: true,
        created_at: now,
      },
    }
  }

  if (/\b(unhealthy|poor condition|failing)\b/.test(lower)) {
    return {
      preview: {
        query_run_id: runId,
        status: 'clarification_needed',
        intent_status: 'clarification_needed',
        interpreted_question: 'Clarification needed: "unhealthy devices" can mean offline status or open Critical events.',
        sql_preview: null,
        clarification_question: 'How would you like to filter unhealthy devices? By non-active operational status (Offline/Maintenance) or by open Critical service events?',
        validation: { passed: true, checks: [], violations: [], warnings: [], tables_referenced: [] },
        assumptions: ['Offline Demo Mode (No Live Backend)'],
        business_terms_used: ['unhealthy'],
        can_execute: false,
        provider: 'Offline Demo Semantic Guard',
        model: 'offline-demo-simulator',
        is_demo_mode: true,
        created_at: now,
      },
    }
  }

  // 4. Domain signal check
  const followUp = isFollowUpText(lower) && historyQuestions.length > 0
  const hasDomainSignal =
    /\b(device|devices|router|routers|switch|switches|firewall|firewalls|gateway|gateways|access points?|site|sites|datacenter|region|north|south|east|west|central|emea|apac|vendor|netedge|omninet|packetflow|skylink|model|firmware|warranty|expiring|serial|asset|service[\s_]+events?|incidents?|alerts?|faults?|flapping|bgp|drift|telemetry|cpu|memory|temp|temperature|packet|latency|active|inactive|offline|maintenance|decommissioned|critical|status|fleet|installed)\b/.test(lower) ||
    Object.keys(CITY_MAP).some((c) => new RegExp(`\\b${c}\\b`).test(lower))

  if (!hasDomainSignal && !followUp) {
    return {
      preview: {
        query_run_id: runId,
        status: 'unsupported',
        intent_status: 'unsupported',
        interpreted_question: `The question '${questionText}' does not map to any table in the fleet schema.`,
        sql_preview: null,
        validation: {
          passed: false,
          checks: ['single_statement', 'select_only', 'table_allowlist', 'schema_isolation', 'prohibited_functions', 'row_limit_clamping'],
          violations: ['No fleet schema tables or attributes matched. Ask about devices, sites, service_events, or telemetry_readings.'],
          warnings: [],
          tables_referenced: [],
        },
        assumptions: ['Offline Demo Mode (No Live Backend)'],
        business_terms_used: [],
        can_execute: false,
        provider: 'Offline Demo Semantic Guard',
        model: 'offline-demo-simulator',
        is_demo_mode: true,
        created_at: now,
      },
    }
  }

  // 5. Parse multi-turn state & execute against deterministic in-memory sample dataset
  const state: ParsedIntent = { target: 'devices' }
  if (followUp) {
    for (const prevQ of historyQuestions) {
      parseIntent(prevQ, state, false)
    }
  }
  parseIntent(questionText, state, followUp)

  const siteById = new Map(DEMO_SITES.map((s) => [s.id, s]))
  const deviceById = new Map(DEMO_DEVICES.map((d) => [d.id, d]))
  const limitVal = state.limit ?? 200

  const sqlWhereParts: string[] = []
  if (state.deviceType) sqlWhereParts.push(`LOWER(TRIM(devices.device_type)) = '${state.deviceType.toLowerCase()}'`)
  if (state.deviceStatus) sqlWhereParts.push(`LOWER(TRIM(devices.status)) = '${state.deviceStatus}'`)
  if (state.region) sqlWhereParts.push(`LOWER(sites.region) = '${state.region.toLowerCase()}'`)
  if (state.cities) sqlWhereParts.push(`LOWER(sites.city) IN (${state.cities.map((c) => `'${c.toLowerCase()}'`).join(', ')})`)
  if (state.city) sqlWhereParts.push(`LOWER(sites.city) = '${state.city.toLowerCase()}'`)
  if (state.siteCode) sqlWhereParts.push(`UPPER(sites.site_code) = '${state.siteCode}'`)
  if (state.vendor) sqlWhereParts.push(`devices.vendor = '${state.vendor}'`)
  if (state.model) sqlWhereParts.push(`LOWER(devices.model) = '${state.model.toLowerCase()}'`)
  if (state.assetTag) sqlWhereParts.push(`UPPER(devices.asset_tag) = '${state.assetTag}'`)
  if (state.installedYear) sqlWhereParts.push(`EXTRACT(YEAR FROM devices.installed_at) = ${state.installedYear}`)
  if (state.warrantyMode === 'missing') sqlWhereParts.push('devices.warranty_expiry IS NULL')
  else if (state.warrantyMode === 'expired') sqlWhereParts.push(`devices.warranty_expiry < '${REFERENCE_DATE}'`)
  else if (state.warrantyMode === 'days') {
    sqlWhereParts.push(`devices.warranty_expiry >= '${REFERENCE_DATE}' AND devices.warranty_expiry <= '${REFERENCE_DATE}'::date + INTERVAL '${state.warrantyDays ?? 60} days'`)
  } else if (state.warrantyMode === 'month') {
    sqlWhereParts.push("devices.warranty_expiry >= '2026-11-01' AND devices.warranty_expiry < '2026-12-01'")
  }
  if (state.target === 'telemetry') {
    if (state.tempCond) sqlWhereParts.push(`telemetry_readings.temperature_c ${state.tempCond[0]} ${state.tempCond[1]}`)
    if (state.cpuCond) sqlWhereParts.push(`telemetry_readings.cpu_percent ${state.cpuCond[0]} ${state.cpuCond[1]}`)
    if (state.memCond) sqlWhereParts.push(`telemetry_readings.memory_percent ${state.memCond[0]} ${state.memCond[1]}`)
    if (state.pktCond) sqlWhereParts.push(`telemetry_readings.packet_loss_percent ${state.pktCond[0]} ${state.pktCond[1]}`)
    if (state.latCond) sqlWhereParts.push(`telemetry_readings.latency_ms ${state.latCond[0]} ${state.latCond[1]}`)
  }
  if (state.target === 'service_events') {
    if (state.eventOpen) sqlWhereParts.push("LOWER(TRIM(service_events.status)) NOT IN ('resolved', 'closed', 'cancelled')")
    else if (state.eventStatus) sqlWhereParts.push(`LOWER(TRIM(service_events.status)) = '${state.eventStatus}'`)
    if (state.severities && state.severities.length > 0) {
      sqlWhereParts.push(`LOWER(TRIM(service_events.severity)) IN (${state.severities.map((s) => `'${s}'`).join(', ')})`)
    }
    if (state.eventType) sqlWhereParts.push(`service_events.event_type = '${state.eventType}'`)
  }
  const sqlWhereClause = sqlWhereParts.length > 0 ? `\nWHERE ${sqlWhereParts.join('\n  AND ')}` : ''

  const filterDevices = (list: DemoDevice[]): DemoDevice[] =>
    list.filter((d) => {
      const site = siteById.get(d.site_id)!
      if (state.deviceType && d.device_type !== state.deviceType) return false
      if (state.deviceStatus && d.status !== state.deviceStatus) return false
      if (state.region && site.region !== state.region) return false
      if (state.cities && !state.cities.includes(site.city)) return false
      if (state.city && site.city !== state.city) return false
      if (state.siteCode && site.site_code !== state.siteCode) return false
      if (state.vendor && d.vendor !== state.vendor) return false
      if (state.model && d.model !== state.model) return false
      if (state.assetTag && d.asset_tag !== state.assetTag) return false
      if (state.installedYear && !d.installed_at.startsWith(String(state.installedYear))) return false
      if (state.warrantyMode === 'missing' && d.warranty_expiry !== null) return false
      if (state.warrantyMode === 'expired' && (!d.warranty_expiry || d.warranty_expiry >= REFERENCE_DATE)) return false
      if (state.warrantyMode === 'days') {
        const endIso = addDaysIso(REFERENCE_DATE, state.warrantyDays ?? 60)
        if (!d.warranty_expiry || d.warranty_expiry < REFERENCE_DATE || d.warranty_expiry > endIso) return false
      }
      if (state.warrantyMode === 'month') {
        const prefix = `${state.warrantyYear ?? 2026}-${String(state.warrantyMonth ?? 11).padStart(2, '0')}-`
        if (!d.warranty_expiry || !d.warranty_expiry.startsWith(prefix)) return false
      }
      return true
    })

  let sqlPreview = ''
  let columns: string[] = []
  let rows: Record<string, unknown>[] = []
  let tablesReferenced: string[] = ['devices']
  const assumptions: string[] = ['Offline Demo Mode (20-device synthetic browser sample — sign in for live 5,000-row PostgreSQL)']

  if (state.duplicateSerials) {
    tablesReferenced = ['devices']
    sqlPreview = 'SELECT UPPER(TRIM(devices.serial_number)) AS normalized_serial, COUNT(*) AS occurrence_count\nFROM devices\nWHERE devices.serial_number IS NOT NULL\nGROUP BY UPPER(TRIM(devices.serial_number))\nHAVING COUNT(*) > 1\nORDER BY occurrence_count DESC\nLIMIT 200;'
    const counts = new Map<string, number>()
    for (const d of DEMO_DEVICES) {
      if (d.serial_number) {
        const sn = d.serial_number.trim().toUpperCase()
        counts.set(sn, (counts.get(sn) ?? 0) + 1)
      }
    }
    columns = ['normalized_serial', 'occurrence_count']
    rows = [...counts.entries()]
      .filter(([, c]) => c > 1)
      .map(([normalized_serial, occurrence_count]) => ({ normalized_serial, occurrence_count }))
  } else if (state.repeatedFlapping) {
    tablesReferenced = ['service_events', 'devices', 'sites']
    sqlPreview = "SELECT devices.asset_tag, devices.device_type, devices.model, sites.site_name, COUNT(service_events.id) AS flapping_count\nFROM service_events\nJOIN devices ON service_events.device_id = devices.id\nJOIN sites ON devices.site_id = sites.id\nWHERE LOWER(service_events.event_type) LIKE '%flap%'\nGROUP BY devices.asset_tag, devices.device_type, devices.model, sites.site_name\nHAVING COUNT(service_events.id) >= 2\nLIMIT 200;"
    const flapCounts = new Map<number, number>()
    for (const ev of DEMO_EVENTS) {
      if (ev.event_type.toLowerCase().includes('flap')) {
        flapCounts.set(ev.device_id, (flapCounts.get(ev.device_id) ?? 0) + 1)
      }
    }
    columns = ['asset_tag', 'device_type', 'model', 'site_name', 'flapping_count']
    rows = [...flapCounts.entries()]
      .filter(([, c]) => c >= 2)
      .map(([devId, flapping_count]) => {
        const d = deviceById.get(devId)!
        const s = siteById.get(d.site_id)!
        return { asset_tag: d.asset_tag, device_type: d.device_type, model: d.model, site_name: s.site_name, flapping_count }
      })
  } else if (state.target === 'sites' && !state.groupBy && !state.warrantyMode) {
    tablesReferenced = ['sites', 'devices']
    const matchingSites = DEMO_SITES.filter((s) => (!state.region || s.region === state.region) && (!state.city || s.city === state.city))
    if (state.scalarCount) {
      sqlPreview = 'SELECT COUNT(*) AS total_sites\nFROM sites;'
      columns = ['total_sites']
      rows = [{ total_sites: matchingSites.length }]
    } else {
      sqlPreview = `SELECT sites.site_code, sites.site_name, sites.city, sites.region, COUNT(devices.id) AS device_count\nFROM sites\nLEFT JOIN devices ON devices.site_id = sites.id\nGROUP BY sites.site_code, sites.site_name, sites.city, sites.region\nORDER BY device_count DESC\nLIMIT ${limitVal};`
      columns = ['site_code', 'site_name', 'city', 'region', 'device_count']
      rows = matchingSites
        .map((s) => ({
          site_code: s.site_code,
          site_name: s.site_name,
          city: s.city,
          region: s.region,
          device_count: DEMO_DEVICES.filter((d) => d.site_id === s.id).length,
        }))
        .sort((a, b) => b.device_count - a.device_count)
        .slice(0, limitVal)
    }
  } else if (state.target === 'telemetry') {
    tablesReferenced = ['telemetry_readings', 'devices', 'sites']
    const allowedIds = new Set(filterDevices(DEMO_DEVICES).map((d) => d.id))
    let matchedTel = DEMO_TELEMETRY.filter((t) => {
      if (!allowedIds.has(t.device_id)) return false
      if (state.tempCond && !compareNum(t.temperature_c, state.tempCond[0], state.tempCond[1])) return false
      if (state.cpuCond && !compareNum(t.cpu_percent, state.cpuCond[0], state.cpuCond[1])) return false
      if (state.memCond && !compareNum(t.memory_percent, state.memCond[0], state.memCond[1])) return false
      if (state.pktCond && !compareNum(t.packet_loss_percent, state.pktCond[0], state.pktCond[1])) return false
      if (state.latCond && !compareNum(t.latency_ms, state.latCond[0], state.latCond[1])) return false
      return true
    })
    const sortKey = state.orderMetric ?? (state.cpuCond ? 'cpu_percent' : state.pktCond ? 'packet_loss_percent' : state.latCond ? 'latency_ms' : 'temperature_c')
    matchedTel = [...matchedTel].sort((a, b) => b[sortKey] - a[sortKey])

    if (state.avgTelemetry || state.groupBy === 'region' || state.groupBy === 'device_type') {
      const grpKey = state.groupBy === 'device_type' ? 'device_type' : 'region'
      const buckets = new Map<string, DemoTelemetry[]>()
      for (const t of matchedTel) {
        const d = deviceById.get(t.device_id)!
        const s = siteById.get(d.site_id)!
        const k = grpKey === 'device_type' ? d.device_type : s.region
        buckets.set(k, [...(buckets.get(k) ?? []), t])
      }
      sqlPreview = `SELECT ${grpKey === 'device_type' ? 'devices.device_type' : 'sites.region'},\n  ROUND(AVG(telemetry_readings.cpu_percent)::numeric, 2) AS avg_cpu_percent,\n  ROUND(AVG(telemetry_readings.temperature_c)::numeric, 2) AS avg_temperature_c,\n  ROUND(AVG(telemetry_readings.packet_loss_percent)::numeric, 2) AS avg_packet_loss_percent,\n  COUNT(*) AS sample_count\nFROM telemetry_readings\nJOIN devices ON telemetry_readings.device_id = devices.id\nJOIN sites ON devices.site_id = sites.id${sqlWhereClause}\nGROUP BY ${grpKey === 'device_type' ? 'devices.device_type' : 'sites.region'}\nLIMIT ${limitVal};`
      columns = [grpKey, 'avg_cpu_percent', 'avg_temperature_c', 'avg_packet_loss_percent', 'sample_count']
      rows = [...buckets.entries()].map(([k, arr]) => ({
        [grpKey]: k,
        avg_cpu_percent: Number((arr.reduce((s, r) => s + r.cpu_percent, 0) / arr.length).toFixed(2)),
        avg_temperature_c: Number((arr.reduce((s, r) => s + r.temperature_c, 0) / arr.length).toFixed(2)),
        avg_packet_loss_percent: Number((arr.reduce((s, r) => s + r.packet_loss_percent, 0) / arr.length).toFixed(2)),
        sample_count: arr.length,
      }))
    } else if (state.scalarCount) {
      sqlPreview = 'SELECT COUNT(*) AS reading_count\nFROM telemetry_readings\nJOIN devices ON telemetry_readings.device_id = devices.id\nJOIN sites ON devices.site_id = sites.id;'
      columns = ['reading_count']
      rows = [{ reading_count: matchedTel.length }]
    } else {
      sqlPreview = `SELECT devices.asset_tag, devices.device_type, devices.model, sites.site_name, sites.region,\n  telemetry_readings.cpu_percent, telemetry_readings.memory_percent, telemetry_readings.temperature_c,\n  telemetry_readings.packet_loss_percent, telemetry_readings.latency_ms\nFROM telemetry_readings\nJOIN devices ON telemetry_readings.device_id = devices.id\nJOIN sites ON devices.site_id = sites.id${sqlWhereClause}\nORDER BY telemetry_readings.${sortKey} DESC\nLIMIT ${limitVal};`
      columns = ['asset_tag', 'device_type', 'model', 'site_name', 'region', 'cpu_percent', 'memory_percent', 'temperature_c', 'packet_loss_percent', 'latency_ms']
      rows = matchedTel.slice(0, limitVal).map((t) => {
        const d = deviceById.get(t.device_id)!
        const s = siteById.get(d.site_id)!
        return {
          asset_tag: d.asset_tag,
          device_type: d.device_type,
          model: d.model,
          site_name: s.site_name,
          region: s.region,
          cpu_percent: t.cpu_percent,
          memory_percent: t.memory_percent,
          temperature_c: t.temperature_c,
          packet_loss_percent: t.packet_loss_percent,
          latency_ms: t.latency_ms,
        }
      })
    }
  } else if (state.target === 'service_events') {
    tablesReferenced = ['service_events', 'devices', 'sites']
    const allowedIds = new Set(filterDevices(DEMO_DEVICES).map((d) => d.id))
    const matchedEvents = DEMO_EVENTS.filter((ev) => {
      if (!allowedIds.has(ev.device_id)) return false
      if (state.eventOpen && (ev.status === 'resolved' || ev.status === 'closed')) return false
      if (state.eventStatus && ev.status !== state.eventStatus) return false
      if (state.severities && !state.severities.includes(ev.severity)) return false
      if (state.eventType && ev.event_type !== state.eventType) return false
      return true
    })

    if (state.groupBy === 'site') {
      sqlPreview = `SELECT sites.site_code, sites.site_name, sites.region, COUNT(service_events.id) AS incident_count\nFROM service_events\nJOIN devices ON service_events.device_id = devices.id\nJOIN sites ON devices.site_id = sites.id${sqlWhereClause}\nGROUP BY sites.site_code, sites.site_name, sites.region\nORDER BY incident_count DESC\nLIMIT ${limitVal};`
      const counts = new Map<number, number>()
      for (const ev of matchedEvents) {
        const d = deviceById.get(ev.device_id)!
        counts.set(d.site_id, (counts.get(d.site_id) ?? 0) + 1)
      }
      columns = ['site_code', 'site_name', 'region', 'incident_count']
      rows = [...counts.entries()]
        .map(([sid, incident_count]) => {
          const s = siteById.get(sid)!
          return { site_code: s.site_code, site_name: s.site_name, region: s.region, incident_count }
        })
        .sort((a, b) => b.incident_count - a.incident_count)
        .slice(0, limitVal)
    } else if (state.groupBy === 'severity' || state.groupBy === 'event_type') {
      const col = state.groupBy
      sqlPreview = `SELECT service_events.${col}, COUNT(service_events.id) AS incident_count\nFROM service_events\nJOIN devices ON service_events.device_id = devices.id\nJOIN sites ON devices.site_id = sites.id${sqlWhereClause}\nGROUP BY service_events.${col}\nORDER BY incident_count DESC\nLIMIT ${limitVal};`
      const counts = new Map<string, number>()
      for (const ev of matchedEvents) {
        counts.set(ev[col], (counts.get(ev[col]) ?? 0) + 1)
      }
      columns = [col, 'incident_count']
      rows = [...counts.entries()].map(([k, incident_count]) => ({ [col]: k, incident_count })).sort((a, b) => b.incident_count - a.incident_count)
    } else if (state.scalarCount) {
      sqlPreview = 'SELECT COUNT(service_events.id) AS event_count\nFROM service_events;'
      columns = ['event_count']
      rows = [{ event_count: matchedEvents.length }]
    } else {
      sqlPreview = `SELECT service_events.id, service_events.event_type, service_events.severity, service_events.status,\n  service_events.opened_at, devices.asset_tag, devices.model, sites.site_code, sites.site_name\nFROM service_events\nJOIN devices ON service_events.device_id = devices.id\nJOIN sites ON devices.site_id = sites.id${sqlWhereClause}\nORDER BY service_events.opened_at DESC\nLIMIT ${limitVal};`
      columns = ['id', 'event_type', 'severity', 'status', 'opened_at', 'asset_tag', 'model', 'site_code', 'site_name']
      rows = matchedEvents.slice(0, limitVal).map((ev) => {
        const d = deviceById.get(ev.device_id)!
        const s = siteById.get(d.site_id)!
        return {
          id: ev.id,
          event_type: ev.event_type,
          severity: ev.severity,
          status: ev.status,
          opened_at: ev.opened_at,
          asset_tag: d.asset_tag,
          model: d.model,
          site_code: s.site_code,
          site_name: s.site_name,
        }
      })
    }
  } else {
    // DEVICES target
    let matchedDevices = filterDevices(DEMO_DEVICES)
    if (state.topSiteFilter && matchedDevices.length > 0) {
      const counts = new Map<number, number>()
      for (const d of matchedDevices) counts.set(d.site_id, (counts.get(d.site_id) ?? 0) + 1)
      const topSiteId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
      matchedDevices = matchedDevices.filter((d) => d.site_id === topSiteId)
    }

    if (state.groupBy) {
      tablesReferenced = state.groupBy === 'region' || state.groupBy === 'site' || state.groupBy === 'city' ? ['devices', 'sites'] : ['devices']
      const counts = new Map<string, number>()
      for (const d of matchedDevices) {
        const s = siteById.get(d.site_id)!
        let key = ''
        if (state.groupBy === 'region') key = s.region
        else if (state.groupBy === 'site') key = `${s.site_code} (${s.site_name})`
        else if (state.groupBy === 'city') key = s.city
        else if (state.groupBy === 'device_type') key = d.device_type
        else if (state.groupBy === 'status') key = d.status
        else if (state.groupBy === 'vendor') key = d.vendor
        else if (state.groupBy === 'model') key = d.model
        else key = d.device_type
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
      const dimLabel = state.groupBy
      sqlPreview = `SELECT ${dimLabel}, COUNT(DISTINCT devices.id) AS device_count\nFROM devices${tablesReferenced.includes('sites') ? '\nJOIN sites ON devices.site_id = sites.id' : ''}${sqlWhereClause}\nGROUP BY ${dimLabel}\nORDER BY device_count DESC\nLIMIT ${limitVal};`
      columns = [dimLabel, 'device_count']
      rows = [...counts.entries()]
        .map(([k, device_count]) => ({ [dimLabel]: k, device_count }))
        .sort((a, b) => b.device_count - a.device_count)
        .slice(0, limitVal)
    } else if (state.scalarCount) {
      tablesReferenced = state.region || state.city || state.siteCode || state.cities ? ['devices', 'sites'] : ['devices']
      sqlPreview = `SELECT COUNT(DISTINCT devices.id) AS total_devices\nFROM devices${tablesReferenced.includes('sites') ? '\nJOIN sites ON devices.site_id = sites.id' : ''}${sqlWhereClause};`
      columns = ['total_devices']
      rows = [{ total_devices: matchedDevices.length }]
    } else {
      tablesReferenced = ['devices', 'sites']
      sqlPreview = `SELECT devices.asset_tag, devices.device_type, devices.vendor, devices.model, devices.status, devices.warranty_expiry, sites.site_code, sites.site_name, sites.region\nFROM devices\nJOIN sites ON devices.site_id = sites.id${sqlWhereClause}\nORDER BY ${state.warrantyMode ? 'devices.warranty_expiry ASC' : 'devices.asset_tag ASC'}\nLIMIT ${limitVal};`
      columns = ['asset_tag', 'device_type', 'vendor', 'model', 'status', 'warranty_expiry', 'site_code', 'site_name', 'region']
      rows = matchedDevices.slice(0, limitVal).map((d) => {
        const s = siteById.get(d.site_id)!
        return {
          asset_tag: d.asset_tag,
          device_type: d.device_type,
          vendor: d.vendor,
          model: d.model,
          status: d.status,
          warranty_expiry: d.warranty_expiry,
          site_code: s.site_code,
          site_name: s.site_name,
          region: s.region,
        }
      })
    }
  }

  return {
    preview: {
      query_run_id: runId,
      status: 'previewed',
      intent_status: 'ready',
      interpreted_question: questionText,
      sql_preview: sqlPreview,
      validation: {
        passed: true,
        checks: ['single_statement', 'select_only', 'table_allowlist', 'schema_isolation', 'prohibited_functions', 'row_limit_clamping'],
        violations: [],
        warnings: [],
        tables_referenced: tablesReferenced,
      },
      assumptions,
      business_terms_used: ['device_count'],
      can_execute: true,
      provider: 'Offline Demo Mode (No Live Backend)',
      model: 'offline-demo-simulator',
      is_demo_mode: true,
      created_at: now,
    },
    result: {
      query_run_id: runId,
      status: 'executed',
      row_count: rows.length,
      columns,
      rows,
      truncated: false,
      execution_duration_ms: 1.2,
      executed_at: now,
      chart_recommendation: {
        chart_type: columns.length === 1 && rows.length === 1 ? 'metric' : state.groupBy ? 'bar' : 'table',
        x_axis: state.groupBy ?? null,
        y_axis: state.groupBy ? columns[1] : null,
        title: `Offline Demo Results (${rows.length} rows)`,
      },
      result_summary:
        rows.length === 0
          ? 'No records in the offline demo sample matched the specified filters.'
          : `Offline Demo: ${rows.length} computed row${rows.length === 1 ? '' : 's'} returned from the synthetic sample dataset.`,
    },
  }
}
