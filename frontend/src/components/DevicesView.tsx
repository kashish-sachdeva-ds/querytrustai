import React, { useState, useEffect, useRef } from 'react'
import {
  Server,
  Search,
  ChevronLeft,
  ChevronRight,
  X,
  RefreshCw,
  ChevronDown,
  AlertTriangle,
  Database,
  Table,
  Columns,
  Key,
  ArrowRight,
  Router,
  Shield,
  Wifi,
  Network,
} from 'lucide-react'
import {
  type DeviceSummary,
  type DeviceDetail,
  type SiteSummary,
  type DeviceCountsResponse,
  type ActiveDataSourceResponse,
  type DataSourceTableInfo,
  fetchDevices,
  fetchDeviceCounts,
  fetchSites,
  fetchActiveDataSource,
} from '../api/client'
import { useAuth } from '../context/AuthContext'
import { withLayoutTransition } from '../motion'
import { readUrlParam, replaceUrlParams } from '../urlState'
import { ExplainButton } from './ExplainButton'
import { PageHeader } from './PageHeader'
import { HumanDate } from './HumanDate'
import { DeviceDetailDrawer } from './DeviceDetailDrawer'
import { InteractiveErdCanvas } from './InteractiveErdCanvas'
import { ViewShimmerSkeleton } from './ViewShimmerSkeleton'
import './DevicesView.css'

function renderDeviceTypeIcon(deviceType?: string) {
  const t = (deviceType || '').toLowerCase()
  if (t.includes('router')) return <Router size={13} aria-hidden="true" />
  if (t.includes('firewall')) return <Shield size={13} aria-hidden="true" />
  if (t.includes('access point') || t.includes('wireless')) return <Wifi size={13} aria-hidden="true" />
  if (t.includes('gateway')) return <Network size={13} aria-hidden="true" />
  return <Server size={13} aria-hidden="true" />
}

interface DevicesViewProps {
  onAskQuestion?: (question: string) => void
}

const readPositiveInteger = (value: string | null, fallback: number) => {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

const readDeviceUrlState = () => {
  const pageSize = readPositiveInteger(readUrlParam('pageSize'), 50)
  const sort = readUrlParam('sort') || 'asset_tag-asc'
  const [sortBy = 'asset_tag', sortDirection = 'asc'] = sort.split('-')

  return {
    page: readPositiveInteger(readUrlParam('page'), 1),
    pageSize: [10, 20, 50, 100].includes(pageSize) ? pageSize : 50,
    search: readUrlParam('q') || '',
    deviceType: readUrlParam('type') || '',
    status: readUrlParam('status') || '',
    siteId: readUrlParam('site') ? readPositiveInteger(readUrlParam('site'), 0) || undefined : undefined,
    sortBy,
    sortDir: sortDirection === 'desc' ? ('desc' as const) : ('asc' as const),
  }
}

const APPROVED_DEVICE_TYPES = new Set(['Switch', 'Router', 'Firewall', 'Access Point', 'Gateway'])
const APPROVED_STATUSES = new Set(['active', 'inactive', 'maintenance', 'decommissioned'])

export const checkDataGlitch = (
  dev: DeviceSummary | DeviceDetail
): { hasGlitch: boolean; message: string; ruleId?: string } => {
  const issues: string[] = []
  let ruleId = ''

  if (!dev.warranty_expiry) {
    issues.push('Missing warranty expiration date')
    ruleId = 'DQ-001a'
  }
  if (!dev.serial_number || dev.serial_number.trim() === '') {
    issues.push('Missing hardware chassis serial number')
    ruleId = ruleId || 'DQ-001b'
  }
  if (
    dev.warranty_expiry &&
    dev.installed_at &&
    new Date(dev.warranty_expiry) < new Date(dev.installed_at)
  ) {
    issues.push('Warranty expiry date precedes installation date')
    ruleId = ruleId || 'DQ-002'
  }
  if (dev.device_type && !APPROVED_DEVICE_TYPES.has(dev.device_type)) {
    issues.push(`Inconsistent category format: "${dev.device_type}"`)
    ruleId = ruleId || 'DQ-004'
  }
  const normStatus = dev.status ? dev.status.trim().toLowerCase() : ''
  if (normStatus && !APPROVED_STATUSES.has(normStatus)) {
    issues.push(`Unapproved lifecycle status: "${dev.status}"`)
    ruleId = ruleId || 'DQ-005'
  }

  if (issues.length > 0) {
    return { hasGlitch: true, message: issues.join('; '), ruleId }
  }
  return { hasGlitch: false, message: '' }
}

export const formatFirmwareVersion = (version?: string | null): string => {
  if (!version) return '—'
  const cleaned = version.replace(/^v+/i, '')
  return `v${cleaned}`
}

export interface WarrantyStatusInfo {
  label: string
  variant: 'expired' | 'warning' | 'covered' | 'unknown'
}

export const getWarrantyStatus = (expiryDateStr?: string | null): WarrantyStatusInfo => {
  if (!expiryDateStr) return { label: 'No warranty on record', variant: 'unknown' }
  const expiry = new Date(expiryDateStr)
  if (isNaN(expiry.getTime())) return { label: expiryDateStr, variant: 'unknown' }

  const today = new Date('2026-10-17')
  const diffTime = expiry.getTime() - today.getTime()
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))

  if (diffDays < 0) {
    return { label: 'Expired', variant: 'expired' }
  } else if (diffDays <= 90) {
    return { label: `Ends in ${diffDays} days`, variant: 'warning' }
  } else {
    return { label: `Covered until ${expiry.getFullYear()}`, variant: 'covered' }
  }
}

type QuickFilterKey = 'all' | 'active' | 'offline' | 'warranty_soon' | 'open_incidents' | 'needs_data_fix'

export const DevicesView: React.FC<DevicesViewProps> = ({ onAskQuestion }) => {
  const { isOfflineDemo } = useAuth()
  const initialUrlState = readDeviceUrlState()
  const [initialSourceReady, setInitialSourceReady] = useState<boolean>(() => isOfflineDemo)
  const [devices, setDevices] = useState<DeviceSummary[]>([])
  const [sites, setSites] = useState<SiteSummary[]>([])
  const [total, setTotal] = useState<number>(0)
  const [page, setPage] = useState<number>(initialUrlState.page)
  const [pageSize, setPageSize] = useState<number>(initialUrlState.pageSize)
  const [totalPages, setTotalPages] = useState<number>(1)
  const [search, setSearch] = useState<string>(initialUrlState.search)
  const [debouncedSearch, setDebouncedSearch] = useState<string>(initialUrlState.search)
  const [deviceType, setDeviceType] = useState<string>(initialUrlState.deviceType)
  const [status, setStatus] = useState<string>(initialUrlState.status)
  const [siteId, setSiteId] = useState<number | undefined>(initialUrlState.siteId)
  const [sortBy, setSortBy] = useState<string>(initialUrlState.sortBy)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialUrlState.sortDir)
  const [quickFilter, setQuickFilter] = useState<QuickFilterKey>('all')
  const [deviceCounts, setDeviceCounts] = useState<DeviceCountsResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const isInitialSearchEffect = useRef(true)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Drawer state
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null)
  const lastFocusedElementRef = useRef<HTMLElement | null>(null)

  // Active Data Source & Schema Catalog States
  const [activeSource, setActiveSource] = useState<ActiveDataSourceResponse | null>(null)
  const [catalogTab, setCatalogTab] = useState<'inventory' | 'schema'>('inventory')
  const [selectedSchemaTable, setSelectedSchemaTable] = useState<string | null>(null)
  const [schemaSearch, setSchemaSearch] = useState<string>('')
  const [schemaViewMode, setSchemaViewMode] = useState<'erd' | 'inspector'>('erd')

  // Load sites, quick counts, and active data source on mount
  useEffect(() => {
    fetchSites()
      .then((res) => setSites(res.items))
      .catch(() => {})
    fetchDeviceCounts()
      .then((counts) => setDeviceCounts(counts))
      .catch(() => {})
    fetchActiveDataSource()
      .then((src) => {
        setActiveSource(src)
        if (src.mode === 'unconfigured' || (src.mode === 'connected' && !src.tables.includes('devices'))) {
          setCatalogTab('schema')
        }
        if (src.schema_details && src.schema_details.length > 0) {
          setSelectedSchemaTable(src.schema_details[0].table_name)
        }
      })
      .catch(() => {})
      .finally(() => setInitialSourceReady(true))
  }, [])

  // Global shortcut '/' to focus search input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Debounce search input (300ms)
  useEffect(() => {
    if (isInitialSearchEffect.current) {
      isInitialSearchEffect.current = false
      return
    }
    const timer = setTimeout(() => {
      withLayoutTransition(() => {
        setDebouncedSearch(search)
        setPage(1)
      })
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const loadDevices = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchDevices({
        page,
        page_size: pageSize,
        search: debouncedSearch || undefined,
        device_type: deviceType || undefined,
        status: status || undefined,
        site_id: siteId,
        has_open_incidents: quickFilter === 'open_incidents' ? true : undefined,
        needs_data_fix: quickFilter === 'needs_data_fix' ? true : undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
      })
      setDevices(res.items)
      setTotal(res.total)
      setTotalPages(res.total_pages)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retrieve inventory data.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadDevices()
  }, [page, pageSize, debouncedSearch, deviceType, status, siteId, sortBy, sortDir, quickFilter])

  useEffect(() => {
    replaceUrlParams({
      page: page === 1 ? null : page,
      pageSize: pageSize === 50 ? null : pageSize,
      q: debouncedSearch || null,
      type: deviceType || null,
      status: status || null,
      site: siteId || null,
      sort: sortBy === 'asset_tag' && sortDir === 'asc' ? null : `${sortBy}-${sortDir}`,
    })
  }, [page, pageSize, debouncedSearch, deviceType, status, siteId, sortBy, sortDir])

  useEffect(() => {
    const syncFiltersFromBrowserHistory = () => {
      const next = readDeviceUrlState()
      withLayoutTransition(() => {
        setPage(next.page)
        setPageSize(next.pageSize)
        setSearch(next.search)
        setDebouncedSearch(next.search)
        setDeviceType(next.deviceType)
        setStatus(next.status)
        setSiteId(next.siteId)
        setSortBy(next.sortBy)
        setSortDir(next.sortDir)
      })
    }
    window.addEventListener('popstate', syncFiltersFromBrowserHistory)
    return () => window.removeEventListener('popstate', syncFiltersFromBrowserHistory)
  }, [])

  useEffect(() => {
    const deviceId = readPositiveInteger(readUrlParam('device'), 0)
    if (!deviceId) return
    openDeviceModal(deviceId)
    replaceUrlParams({ device: null })
  }, [])

  const openDeviceModal = (id: number) => {
    lastFocusedElementRef.current = document.activeElement as HTMLElement
    setSelectedDeviceId(id)
  }

  const closeDeviceModal = () => {
    setSelectedDeviceId(null)
    lastFocusedElementRef.current?.focus()
  }

  const handleSelectQuickFilter = (qf: QuickFilterKey) => {
    setQuickFilter(qf)
    setPage(1)
    if (qf === 'all') {
      setStatus('')
      setSortBy('asset_tag')
      setSortDir('asc')
    } else if (qf === 'active') {
      setStatus('active')
    } else if (qf === 'offline') {
      setStatus('offline')
    } else if (qf === 'warranty_soon') {
      setStatus('')
      setSortBy('warranty_expiry')
      setSortDir('asc')
    } else {
      setStatus('')
    }
  }

  const renderStatusPill = (devStatus: string) => {
    const s = devStatus.toLowerCase()
    let className = 'status-semantic-pill '
    let label = 'Active'
    if (s.includes('active')) {
      className += 'active'
      label = 'Active'
    } else if (s.includes('maint')) {
      className += 'maintenance'
      label = 'Maintenance'
    } else if (s.includes('decom')) {
      className += 'decommissioned'
      label = 'Retired'
    } else {
      className += 'offline'
      label = 'Offline'
    }

    return (
      <span className={className}>
        <span className="status-dot-indicator" aria-hidden="true" />
        <span>{label}</span>
      </span>
    )
  }

  // Filtered tables for schema view
  const schemaTables: DataSourceTableInfo[] = activeSource?.mode === 'unconfigured'
    ? []
    : (activeSource?.schema_details ?? [
    {
      table_name: 'devices',
      columns: [
        { name: 'id', data_type: 'integer', is_nullable: false },
        { name: 'asset_tag', data_type: 'varchar(50)', is_nullable: false },
        { name: 'device_type', data_type: 'varchar(50)', is_nullable: false },
        { name: 'vendor', data_type: 'varchar(100)', is_nullable: false },
        { name: 'model', data_type: 'varchar(100)', is_nullable: false },
        { name: 'firmware_version', data_type: 'varchar(50)', is_nullable: false },
        { name: 'site_id', data_type: 'integer', is_nullable: false },
        { name: 'status', data_type: 'varchar(30)', is_nullable: false },
        { name: 'installed_at', data_type: 'timestamp with time zone', is_nullable: false },
        { name: 'warranty_expiry', data_type: 'timestamp with time zone', is_nullable: true },
        { name: 'serial_number', data_type: 'varchar(100)', is_nullable: true },
      ],
      row_count_estimate: 5000,
    },
    {
      table_name: 'sites',
      columns: [
        { name: 'id', data_type: 'integer', is_nullable: false },
        { name: 'name', data_type: 'varchar(100)', is_nullable: false },
        { name: 'site_code', data_type: 'varchar(20)', is_nullable: false },
        { name: 'region', data_type: 'varchar(50)', is_nullable: false },
        { name: 'timezone', data_type: 'varchar(50)', is_nullable: false },
      ],
      row_count_estimate: 50,
    },
    {
      table_name: 'service_events',
      columns: [
        { name: 'id', data_type: 'integer', is_nullable: false },
        { name: 'device_id', data_type: 'integer', is_nullable: false },
        { name: 'event_type', data_type: 'varchar(50)', is_nullable: false },
        { name: 'severity', data_type: 'varchar(20)', is_nullable: false },
        { name: 'description', data_type: 'text', is_nullable: false },
        { name: 'started_at', data_type: 'timestamp with time zone', is_nullable: false },
        { name: 'resolved_at', data_type: 'timestamp with time zone', is_nullable: true },
      ],
      row_count_estimate: 1500,
    },
    {
      table_name: 'telemetry_readings',
      columns: [
        { name: 'id', data_type: 'integer', is_nullable: false },
        { name: 'device_id', data_type: 'integer', is_nullable: false },
        { name: 'recorded_at', data_type: 'timestamp with time zone', is_nullable: false },
        { name: 'cpu_utilization_pct', data_type: 'double precision', is_nullable: false },
        { name: 'memory_utilization_pct', data_type: 'double precision', is_nullable: false },
        { name: 'temperature_celsius', data_type: 'double precision', is_nullable: false },
        { name: 'packet_loss_pct', data_type: 'double precision', is_nullable: false },
        { name: 'error_rate', data_type: 'double precision', is_nullable: false },
      ],
      row_count_estimate: 25000,
    },
  ])

  const tablesFiltered = schemaTables.filter((t) =>
    t.table_name.toLowerCase().includes(schemaSearch.toLowerCase()) ||
    t.columns.some((c) => c.name.toLowerCase().includes(schemaSearch.toLowerCase()))
  )

  const activeTableDetail =
    schemaTables.find((t) => t.table_name === (selectedSchemaTable || schemaTables[0]?.table_name)) ||
    schemaTables[0]

  if (!initialSourceReady && !isOfflineDemo) {
    return <ViewShimmerSkeleton title="Loading Data Catalog..." />
  }

  return (
    <div className="devices-view-container">
      {/* 1. Unified Responsive Header */}
      <PageHeader
        title={catalogTab === 'schema' ? 'Data catalog & schema explorer' : 'Hardware & asset catalog'}
        description={
          activeSource?.mode === 'connected'
            ? `Connected to database '${activeSource.name}' (${activeSource.table_count} tables, ${activeSource.column_count ?? 0} columns). All natural-language queries run against this schema.`
            : 'Search and inspect 5,000 synthetic network devices, operating sites, and schema definitions across your workspace.'
        }
        helpText="Toggle between Hardware & Asset Inventory and Schema & Data Model. Click any table to inspect column data types, nullability, and run instant natural-language questions."
        actions={
          <div className="devices-hero-actions">
            <span className="devices-count-pill">
              {catalogTab === 'schema' ? <Database size={12} /> : <Server size={12} />}
              <span>
                {catalogTab === 'schema'
                  ? `${activeSource?.table_count ?? 4} tables · ${activeSource?.column_count ?? 28} columns`
                  : `${total.toLocaleString()} assets`}
              </span>
            </span>
            <button
              type="button"
              className="devices-refresh-btn"
              onClick={() => {
                loadDevices()
                fetchActiveDataSource().then(setActiveSource).catch(() => {})
              }}
              disabled={loading}
              title="Refresh catalog inventory and schema"
            >
              <RefreshCw size={13} className={loading ? 'spin-icon' : ''} />
              <span>Refresh</span>
            </button>
            <ExplainButton
              title="Data Catalog & Schema Explorer"
              explanation="QueryTrust AI automatically catalogues and introspects registered databases. In demo mode, it models 5,000 synthetic devices; when BYOD is connected, it explores your actual tables and columns with SELECT-only safety."
            />
          </div>
        }
      />

      {/* 2. Top-level Segmented Control: [ Asset Inventory ] vs [ Schema & Data Model ] */}
      <div className="catalog-tab-switcher" role="tablist" aria-label="Catalog views">
        <button
          type="button"
          role="tab"
          aria-selected={catalogTab === 'inventory'}
          className={`catalog-tab-btn ${catalogTab === 'inventory' ? 'active' : ''}`}
          onClick={() => setCatalogTab('inventory')}
        >
          <Server size={14} />
          <span>Hardware & Asset Inventory</span>
          {activeSource?.mode === 'sandbox' && <span className="catalog-tab-pill">5,000</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={catalogTab === 'schema'}
          className={`catalog-tab-btn ${catalogTab === 'schema' ? 'active' : ''}`}
          onClick={() => setCatalogTab('schema')}
        >
          <Database size={14} />
          <span>Schema & Data Model</span>
          <span className="catalog-tab-pill">{activeSource?.table_count ?? 4} tables</span>
        </button>
      </div>

      {/* ── SUB-TAB 1: SCHEMA MODEL VIEW (Cached in memory for instant 0ms switching) ── */}
      <div style={{ display: catalogTab === 'schema' ? 'block' : 'none' }}>
        <div className="schema-model-view">
          {/* Active Data Source Summary Banner */}
          <div className="schema-source-card">
            <div className="schema-source-info">
              <div className="schema-source-header">
                <span className={`schema-status-badge ${activeSource?.mode === 'connected' ? 'connected' : 'sandbox'}`}>
                  <span className="status-dot-indicator" />
                  {activeSource?.mode === 'connected'
                    ? 'Active Enterprise Database'
                    : activeSource?.mode === 'unconfigured'
                      ? 'Workspace Not Configured'
                      : 'Demo Sandbox Catalog'}
                </span>
                <span className="schema-source-title">{activeSource?.name ?? 'Synthetic Networking Sandbox'}</span>
              </div>
              <p className="schema-source-meta">
                Database: <code>{activeSource?.mode === 'unconfigured' ? 'none' : (activeSource?.database_name ?? 'querytrust')}</code> &bull; Engine: <code>{activeSource?.db_type ?? 'postgresql'}</code> &bull; Tables: <strong>{activeSource?.table_count ?? 4}</strong> &bull; Columns: <strong>{activeSource?.column_count ?? 28}</strong>
              </p>
            </div>
            {onAskQuestion && (
              <button
                type="button"
                className="schema-ask-btn"
                onClick={() => onAskQuestion(selectedSchemaTable ? `What are the columns and sample data in table ${selectedSchemaTable}?` : 'Show me what data is available')}
              >
                <ArrowRight size={13} />
                <span>Ask question about schema &rarr;</span>
              </button>
            )}
          </div>

          {schemaTables.length === 0 ? (
            <div className="schema-empty-state" style={{ padding: '3.5rem 1.5rem', textAlign: 'center', background: 'var(--qt-surface)', borderRadius: '12px', border: '1px solid var(--qt-border)' }}>
              <Database size={36} className="text-secondary" style={{ margin: '0 auto 0.75rem auto' }} />
              <h4>No database tables discovered</h4>
              <p style={{ maxWidth: '450px', margin: '0 auto' }}>
                No schema metadata is available because no database is connected to this workspace yet. Connect an external database in Data Sources or load sample data.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Schema View Sub-Mode Switcher */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'inline-flex', gap: '4px', backgroundColor: 'var(--bg-surface-2)', padding: '2px', borderRadius: '6px', border: '1px solid var(--border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => setSchemaViewMode('erd')}
                    style={{
                      padding: '5px 12px',
                      fontSize: '12px',
                      fontWeight: 500,
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: schemaViewMode === 'erd' ? 'var(--color-surface)' : 'transparent',
                      color: schemaViewMode === 'erd' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    Visual ERD Schema Graph
                  </button>
                  <button
                    type="button"
                    onClick={() => setSchemaViewMode('inspector')}
                    style={{
                      padding: '5px 12px',
                      fontSize: '12px',
                      fontWeight: 500,
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: schemaViewMode === 'inspector' ? 'var(--color-surface)' : 'transparent',
                      color: schemaViewMode === 'inspector' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    Table Column Inspector
                  </button>
                </div>
              </div>

              {schemaViewMode === 'erd' ? (
                <InteractiveErdCanvas onAskQuestion={onAskQuestion} />
              ) : (
                /* Master-Detail Layout: Table List (Left) + Column Inspector (Right) */
                <div className="schema-layout-grid">
            {/* Left Column: Tables List */}
            <aside className="schema-sidebar-panel">
              <div className="schema-sidebar-header">
                <div className="schema-search-box">
                  <Search size={14} className="schema-search-icon" />
                  <input
                    type="text"
                    placeholder="Search tables..."
                    value={schemaSearch}
                    onChange={(e) => setSchemaSearch(e.target.value)}
                    className="schema-search-input"
                  />
                  {schemaSearch && (
                    <button type="button" onClick={() => setSchemaSearch('')} className="schema-search-clear">
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
              <div className="schema-table-items" role="listbox">
                {tablesFiltered.map((tbl) => {
                  const isSelected = (selectedSchemaTable || schemaTables[0]?.table_name) === tbl.table_name
                  return (
                    <button
                      key={tbl.table_name}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`schema-table-item ${isSelected ? 'active' : ''}`}
                      onClick={() => setSelectedSchemaTable(tbl.table_name)}
                    >
                      <div className="schema-table-item-name">
                        <Table size={14} className="text-secondary" />
                        <span>{tbl.table_name}</span>
                      </div>
                      <div className="schema-table-item-meta">
                        <span className="schema-col-count">{tbl.columns.length} cols</span>
                        {tbl.row_count_estimate !== undefined && tbl.row_count_estimate !== null && (
                          <span className="schema-row-estimate">~{tbl.row_count_estimate.toLocaleString()} rows</span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            </aside>

            {/* Right Column: Columns & Details for Active Table */}
            <section className="schema-content-panel">
              {activeTableDetail ? (
                <>
                  <div className="schema-detail-header">
                    <div>
                      <h3 className="schema-table-heading">
                        <Table size={18} className="text-accent" />
                        <span>public.{activeTableDetail.table_name}</span>
                      </h3>
                      <p className="schema-table-sub">
                        {activeTableDetail.columns.length} columns defined &bull; Read-only SELECT access enforced
                      </p>
                    </div>
                    {onAskQuestion && (
                      <button
                        type="button"
                        className="schema-query-table-btn"
                        onClick={() => onAskQuestion(`Show sample rows from table ${activeTableDetail.table_name}`)}
                      >
                        Query this table &rarr;
                      </button>
                    )}
                  </div>

                  <div className="schema-columns-table-wrapper">
                    <table className="schema-columns-table">
                      <thead>
                        <tr>
                          <th>Column Name</th>
                          <th>Data Type</th>
                          <th>Nullable</th>
                          <th>Constraints / Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeTableDetail.columns.map((col) => {
                          const isPk = col.name === 'id' || col.name.endsWith('_id')
                          return (
                            <tr key={col.name}>
                              <td className="schema-col-name-cell">
                                <div className="schema-col-name-wrapper">
                                  {isPk ? (
                                    <Key size={13} className={col.name === 'id' ? 'text-accent' : 'text-secondary'} />
                                  ) : (
                                    <Columns size={13} className="text-muted" />
                                  )}
                                  <code>{col.name}</code>
                                </div>
                              </td>
                              <td>
                                <span className="schema-type-pill">{col.data_type}</span>
                              </td>
                              <td>
                                {col.is_nullable ? (
                                  <span className="schema-null-pill nullable">NULL</span>
                                ) : (
                                  <span className="schema-null-pill not-null">NOT NULL</span>
                                )}
                              </td>
                              <td className="schema-notes-cell">
                                {col.name === 'id' ? 'Primary Key (Serial)' : isPk ? 'Foreign Key Reference' : '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="schema-empty-state">
                  <Table size={32} className="text-secondary" />
                  <h4>Select a table to inspect schema</h4>
                  <p>Choose a table from the list on the left to see its columns, data types, and nullability.</p>
                </div>
              )}
            </section>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── SUB-TAB 2: HARDWARE & ASSET INVENTORY (Cached in memory for instant 0ms switching) ── */}
      <div style={{ display: catalogTab === 'inventory' ? 'block' : 'none' }}>
        <div className="inventory-model-view">
          {/* Notice banner if operating against external DB without devices table */}
          {activeSource?.mode === 'connected' && !activeSource.tables.includes('devices') && (
            <div className="connected-notice-banner">
              <Database size={16} className="text-accent" />
              <div>
                <strong>Operating against external database '{activeSource.name}'</strong>
                <p>This database contains {activeSource.table_count} business tables ({activeSource.tables.slice(0, 5).join(', ')}...). To inspect their columns, switch to the <strong>Schema &amp; Data Model</strong> tab above or ask natural-language questions in &apos;Query Studio&apos;. To view synthetic fleet hardware inventory, switch back to the Demo Sandbox in &apos;Sources &amp; Kernel&apos;.</p>
              </div>
              <button type="button" className="schema-switch-btn" onClick={() => setCatalogTab('schema')}>
                Switch to Schema View &rarr;
              </button>
            </div>
          )}

          {/* 2. QUICK FILTER CHIPS with server-sourced counts */}
          <div className="devices-quick-chips" role="group" aria-label="Quick filters">
        <button
          type="button"
          className={`quick-chip ${quickFilter === 'all' ? 'active' : ''}`}
          onClick={() => handleSelectQuickFilter('all')}
        >
          All{deviceCounts ? ` · ${deviceCounts.total.toLocaleString()}` : ''}
        </button>
        <button
          type="button"
          className={`quick-chip ${quickFilter === 'active' ? 'active' : ''}`}
          onClick={() => handleSelectQuickFilter('active')}
          title="Standard operational equipment (groups casing variants)"
        >
          Active{deviceCounts ? ` · ${deviceCounts.active.toLocaleString()}` : ''}
        </button>
        <button
          type="button"
          className={`quick-chip ${quickFilter === 'offline' ? 'active' : ''}`}
          onClick={() => handleSelectQuickFilter('offline')}
          title="Powered off or awaiting link activation"
        >
          Offline{deviceCounts ? ` · ${deviceCounts.offline.toLocaleString()}` : ''}
        </button>
        <button
          type="button"
          className={`quick-chip ${quickFilter === 'warranty_soon' ? 'active' : ''}`}
          onClick={() => handleSelectQuickFilter('warranty_soon')}
          title="Sorted by upcoming warranty expiration dates"
        >
          Warranty ending soon
        </button>
        <button
          type="button"
          className={`quick-chip ${quickFilter === 'open_incidents' ? 'active' : ''}`}
          onClick={() => handleSelectQuickFilter('open_incidents')}
          title="Equipment with active maintenance incidents"
        >
          Has open incidents{deviceCounts ? ` · ${deviceCounts.open_incidents.toLocaleString()}` : ''}
        </button>
        <button
          type="button"
          className={`quick-chip ${quickFilter === 'needs_data_fix' ? 'active' : ''}`}
          onClick={() => handleSelectQuickFilter('needs_data_fix')}
          title="Equipment flagged by DQ-001..DQ-005 (missing serial/warranty, inverted dates, duplicate serials, category formatting, unapproved status)"
        >
          Needs data fix{deviceCounts ? ` · ${deviceCounts.needs_data_fix.toLocaleString()}` : ''}
        </button>
      </div>

      {/* 3. SEARCH & DROPDOWN TOOLBAR */}
      <div className="devices-filter-toolbar flex flex-wrap sm:flex-nowrap items-center gap-3">
        {/* Search Input */}
        <div className="devices-search-box min-w-0 w-full sm:min-w-[260px] flex-1">
          <Search size={14} className="devices-search-icon" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search asset tag, model, vendor, or serial..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="devices-search-input"
            aria-label="Search equipment"
          />
          <div className="devices-search-badges">
            {search ? (
              <button
                type="button"
                className="devices-clear-btn"
                onClick={() => setSearch('')}
                title="Clear search"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            ) : (
              <span className="devices-search-kbd">/</span>
            )}
          </div>
        </div>

        {/* Type Select */}
        <div className="select-control-wrapper">
          <label htmlFor="filter-device-type" className="sr-only">Filter by Device Type</label>
          <select
            id="filter-device-type"
            value={deviceType}
            onChange={(e) => {
              withLayoutTransition(() => {
                setDeviceType(e.target.value)
                setPage(1)
              })
            }}
            className="accessible-native-select"
            aria-label="Filter by Device Type"
          >
            <option value="">All types</option>
            <option value="switch">Switch</option>
            <option value="router">Router</option>
            <option value="access point">Access Point</option>
            <option value="gateway">Gateway</option>
            <option value="firewall">Firewall</option>
          </select>
          <ChevronDown size={14} className="select-dropdown-icon" aria-hidden="true" />
        </div>

        {/* Status Select */}
        <div className="select-control-wrapper">
          <label htmlFor="filter-status" className="sr-only">Filter by Status</label>
          <select
            id="filter-status"
            value={status}
            onChange={(e) => {
              withLayoutTransition(() => {
                setStatus(e.target.value)
                setPage(1)
              })
            }}
            className="accessible-native-select"
            aria-label="Filter by Status"
          >
            <option value="">All statuses</option>
            <option value="active">Active ({deviceCounts?.active.toLocaleString() ?? '…'})</option>
            <option value="offline">Offline ({deviceCounts?.offline.toLocaleString() ?? '…'})</option>
            <option value="maintenance">Maintenance ({deviceCounts?.maintenance.toLocaleString() ?? '…'})</option>
            <option value="retired">Retired ({deviceCounts?.retired.toLocaleString() ?? '…'})</option>
          </select>
          <ChevronDown size={14} className="select-dropdown-icon" aria-hidden="true" />
        </div>

        {/* Site Select */}
        <div className="select-control-wrapper">
          <label htmlFor="filter-site" className="sr-only">Filter by Site</label>
          <select
            id="filter-site"
            value={siteId !== undefined ? siteId : ''}
            onChange={(e) => {
              const val = e.target.value ? parseInt(e.target.value) : undefined
              withLayoutTransition(() => {
                setSiteId(val)
                setPage(1)
              })
            }}
            className="accessible-native-select"
            aria-label="Filter by Site"
          >
            <option value="">All sites ({sites.length || 50})</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.site_name} ({s.region})
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="select-dropdown-icon" aria-hidden="true" />
        </div>

        {/* Sort Select */}
        <div className="select-control-wrapper whitespace-nowrap shrink-0">
          <label htmlFor="filter-sort" className="sr-only">Sort Devices</label>
          <select
            id="filter-sort"
            value={`${sortBy}-${sortDir}`}
            onChange={(e) => {
              const [sb, sd] = e.target.value.split('-')
              withLayoutTransition(() => {
                setSortBy(sb)
                setSortDir(sd as 'asc' | 'desc')
                setPage(1)
              })
            }}
            className="accessible-native-select"
            aria-label="Sort Devices"
          >
            <option value="asset_tag-asc">Sort: Tag (A-Z)</option>
            <option value="asset_tag-desc">Sort: Tag (Z-A)</option>
            <option value="model-asc">Sort: Model (A-Z)</option>
            <option value="installed_at-desc">Sort: Installed (Newest)</option>
            <option value="installed_at-asc">Sort: Installed (Oldest)</option>
            <option value="warranty_expiry-asc">Sort: Warranty (Expiring Soon)</option>
          </select>
          <ChevronDown size={14} className="select-dropdown-icon" aria-hidden="true" />
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="security-alert-box alert-error" role="alert">
          <div className="alert-title">Error Loading Inventory</div>
          <div className="alert-desc">{error}</div>
        </div>
      )}

      {/* 4. ENTERPRISE DATA TABLE / RESPONSIVE CARDS */}
      <div className="devices-table-card layout-transition-target">
        <div className="devices-table-container overflow-x-auto">
          <table className="devices-table">
            <thead>
              <tr className="devices-table-header">
                <th style={{ width: '160px' }}>Asset tag</th>
                <th style={{ width: '120px' }}>Type</th>
                <th>Model / vendor</th>
                <th style={{ width: '180px' }}>Site &amp; region</th>
                <th style={{ width: '130px' }}>Status</th>
                <th style={{ width: '130px' }}>Installed</th>
                <th style={{ width: '195px', minWidth: '195px' }}>Warranty</th>
              </tr>
            </thead>
            <tbody>
              {loading && devices.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '3.5rem 1rem' }}>
                    <div className="table-loading-spinner" style={{ margin: '0 auto 0.75rem auto' }} />
                    <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                      Loading equipment inventory...
                    </span>
                  </td>
                </tr>
              ) : devices.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '3.5rem 1rem' }}>
                    <Server size={30} style={{ color: 'var(--color-text-muted)', margin: '0 auto 0.5rem auto' }} />
                    <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      {activeSource?.mode === 'unconfigured' || (total === 0 && !search && !deviceType && !status)
                        ? 'No equipment records in this workspace'
                        : 'No devices match filters'}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '0.25rem' }}>
                      {activeSource?.mode === 'unconfigured' || (total === 0 && !search && !deviceType && !status)
                        ? 'Connect an external PostgreSQL database in Sources & Kernel or load sample educational sandbox data.'
                        : 'Try clearing filters or broadening search parameters.'}
                    </div>
                  </td>
                </tr>
              ) : (
                devices.map((dev) => {
                  const glitch = checkDataGlitch(dev)
                  const isInverted =
                    dev.warranty_expiry &&
                    dev.installed_at &&
                    new Date(dev.warranty_expiry) < new Date(dev.installed_at)
                  const warrantyInfo = getWarrantyStatus(dev.warranty_expiry)

                  return (
                    <tr
                      key={dev.id}
                      className="devices-table-row group"
                      onClick={() => openDeviceModal(dev.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          openDeviceModal(dev.id)
                        }
                      }}
                      aria-label={`Inspect ${dev.asset_tag} details`}
                    >
                      {/* Asset Tag Token */}
                      <td data-label="Asset Tag">
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                          <span className="asset-tag-token">{dev.asset_tag}</span>
                          {glitch.hasGlitch && (
                            <span
                              className="data-attention-pill"
                              title={`Data needs attention: ${glitch.message}`}
                            >
                              <AlertTriangle size={10} />
                              Needs attention
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Device Type */}
                      <td data-label="Type">
                        <div className="device-type-thumb-badge">
                          <span className="device-type-icon-box">
                            {renderDeviceTypeIcon(dev.device_type)}
                          </span>
                          <span className="device-type-token">{dev.device_type}</span>
                        </div>
                      </td>

                      {/* Model & Vendor */}
                      <td data-label="Model / Vendor">
                        <div className="model-vendor-cell">
                          <span className="model-name-text" title={dev.model}>
                            {dev.model}
                          </span>
                          <span
                            className="vendor-subtle-text"
                            title={`${dev.vendor} • ${formatFirmwareVersion(dev.firmware_version)}`}
                          >
                            {dev.vendor} &bull; {formatFirmwareVersion(dev.firmware_version)}
                          </span>
                        </div>
                      </td>

                      {/* Site & Region */}
                      <td data-label="Site & Region">
                        <div className="site-cell-wrap">
                          <span
                            className="site-name-text"
                            title={dev.site_name || `Site #${dev.site_id}`}
                          >
                            {dev.site_name || `Site #${dev.site_id}`}
                          </span>
                          <span className="region-code-badge">
                            {dev.region || 'Region'}
                          </span>
                        </div>
                      </td>

                      {/* Status Semantic Pill */}
                      <td data-label="Status">{renderStatusPill(dev.status)}</td>

                      {/* Installed Date */}
                      <td data-label="Installed" className="cell-installed">
                        <span className="mono-date-text">
                          <HumanDate iso={dev.installed_at} fallback="—" />
                        </span>
                      </td>

                      {/* Warranty Column: Inverted -> 'Date error', Missing -> 'No warranty on record', else relative */}
                      <td data-label="Warranty" className="cell-warranty">
                        {isInverted ? (
                          <span
                            className="warranty-status-pill warning"
                            title="Date error: Recorded warranty expiration precedes installation date. See Data health."
                          >
                            Date error
                          </span>
                        ) : !dev.warranty_expiry ? (
                          <span
                            className="warranty-status-pill empty"
                            title="No warranty expiration date on record for this hardware asset."
                          >
                            No warranty on record
                          </span>
                        ) : (
                          <span
                            className={`warranty-status-pill ${warrantyInfo.variant}`}
                            title={`Expiration date: ${dev.warranty_expiry}`}
                          >
                            {warrantyInfo.label}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 5. PAGINATION FOOTER */}
        <div className="pagination-bar">
          <div className="pagination-info">
            Showing <span className="pagination-strong">{total > 0 ? (page - 1) * pageSize + 1 : 0}-{Math.min(page * pageSize, total)}</span> of <span className="pagination-strong">{total.toLocaleString()}</span>
          </div>

          <div className="pagination-controls">
            <div className="page-size-wrap">
              <label htmlFor="devices-page-size" className="page-size-label">Rows per page:</label>
              <select
                id="devices-page-size"
                value={pageSize}
                onChange={(e) => {
                  withLayoutTransition(() => {
                    setPageSize(Number(e.target.value))
                    setPage(1)
                  })
                }}
                className="page-size-select"
                aria-label="Rows per page"
              >
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="page-buttons">
              <button
                type="button"
                className="page-nav-btn"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="page-current">
                Page {page} of {Math.max(1, totalPages)}
              </span>
              <button
                type="button"
                className="page-nav-btn"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>

      {/* 6. ASSET INSPECT SLIDE-OVER DRAWER */}
      <DeviceDetailDrawer
        deviceId={selectedDeviceId}
        onClose={closeDeviceModal}
        onAskQuestion={onAskQuestion}
      />
    </div>
  )
}
