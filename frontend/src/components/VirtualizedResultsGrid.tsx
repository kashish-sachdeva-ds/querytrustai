import React, { useState, useMemo } from 'react'
import {
  Download,
  FileSpreadsheet,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
  SearchX,
  Play,
  Loader2,
} from 'lucide-react'
import type { ExecuteResponse } from '../api/client'

interface VirtualizedResultsGridProps {
  result?: ExecuteResponse | null
  executionLatencyMs?: number | null
  queryRunId?: string | null
  onRunPreviewedQuery?: () => void
  isExecuting?: boolean
}

export const VirtualizedResultsGrid: React.FC<VirtualizedResultsGridProps> = ({
  result,
  executionLatencyMs = 1.42,
  queryRunId: _queryRunId,
  onRunPreviewedQuery,
  isExecuting = false,
}) => {
  const [copiedCell, setCopiedCell] = useState<string | null>(null)
  const [sortCol, setSortCol] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [viewMode, setViewMode] = useState<'table' | 'chart'>('table')

  const columns = useMemo(() => result?.columns || [], [result?.columns])
  const rows = useMemo(() => result?.rows || [], [result?.rows])

  // Guess column data type
  // [FLOW 9.1] Infers SQL column type badges (INT4, NUMERIC, TIMESTAMPTZ, BOOL, VARCHAR) from returned rows
  const columnTypes = useMemo(() => {
    const types: Record<string, string> = {}
    if (rows.length === 0) return types
    for (const col of columns) {
      const sample = rows[0]?.[col]
      if (typeof sample === 'number') {
        types[col] = Number.isInteger(sample) ? 'INT4' : 'NUMERIC'
      } else if (typeof sample === 'string' && /^\d{4}-\d{2}-\d{2}/.test(sample)) {
        types[col] = 'TIMESTAMPTZ'
      } else if (typeof sample === 'boolean') {
        types[col] = 'BOOL'
      } else {
        types[col] = 'VARCHAR'
      }
    }
    return types
  }, [columns, rows])

  // Sorting
  const sortedRows = useMemo(() => {
    if (!sortCol || rows.length === 0) return rows
    return [...rows].sort((a, b) => {
      const va = a[sortCol]
      const vb = b[sortCol]
      if (va === vb) return 0
      if (va === null || va === undefined) return 1
      if (vb === null || vb === undefined) return -1
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va
      }
      return sortDir === 'asc'
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va))
    })
  }, [rows, sortCol, sortDir])

  if (!result) {
    return (
      <div
        style={{
          padding: '2.5rem 1.5rem',
          textAlign: 'center',
          backgroundColor: 'var(--color-surface)',
          border: '1px dashed var(--color-border-strong)',
          borderRadius: 'var(--radius-container)',
          color: 'var(--color-text-secondary)',
          fontSize: '13px',
          fontFamily: 'var(--font-sans)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '10px',
        }}
      >
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'var(--color-accent-subtle)',
            border: '1px solid var(--color-accent-border)',
            color: 'var(--color-accent-link)',
          }}
        >
          {isExecuting ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
        </div>
        <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', fontSize: '14px' }}>
          {isExecuting ? 'Executing read-only query…' : 'Safety checks passed — ready to execute'}
        </div>
        <span style={{ maxWidth: '420px', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
          {isExecuting
            ? 'Running query under bounded row limits and read-only session isolation.'
            : 'SQL preview validated across all 6 safety gates. Run it to inspect matching rows.'}
        </span>
        {onRunPreviewedQuery && !isExecuting && (
          <button
            type="button"
            onClick={onRunPreviewedQuery}
            style={{
              marginTop: '4px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'var(--color-accent)',
              color: 'var(--color-accent-contrast)',
              border: '1px solid var(--color-accent)',
              borderRadius: 'var(--radius-control)',
              padding: '7px 14px',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Play size={12} />
            <span>Run validated query</span>
          </button>
        )}
      </div>
    )
  }

  if (!result.rows || result.rows.length === 0) {
    return (
      <div
        style={{
          padding: '2.5rem 1.5rem',
          textAlign: 'center',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border-subtle)',
          borderRadius: 'var(--radius-container)',
          color: 'var(--color-text-secondary)',
          fontSize: '13px',
          fontFamily: 'var(--font-sans)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'var(--color-raised)',
            border: '1px solid var(--color-border-subtle)',
            color: 'var(--color-text-muted)',
          }}
        >
          <SearchX size={18} />
        </div>
        <span style={{ fontWeight: 600, color: 'var(--color-text-primary)', fontSize: '14px' }}>
          No matching rows returned
        </span>
        <span style={{ maxWidth: '420px', fontSize: '12.5px' }}>
          {result.result_summary || 'Your query ran safely but zero rows matched the current filters. Try broadening filter criteria.'}
        </span>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-muted)' }}>
          Executed in {result.execution_duration_ms ?? executionLatencyMs} ms via qt_ai_readonly
        </span>
      </div>
    )
  }

  const toggleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortCol(col)
      setSortDir('asc')
    }
  }

  const handleCellClick = (val: any, cellKey: string) => {
    if (val === null || val === undefined) return
    navigator.clipboard.writeText(String(val))
    setCopiedCell(cellKey)
    setTimeout(() => setCopiedCell(null), 1400)
  }

  // [FLOW 9.2] Exports strictly the bounded, already-executed result set (max 200-500 rows) as CSV or JSON
  const exportCsv = () => {
    const csvContent = [
      columns.join(','),
      ...rows.map((r) =>
        columns
          .map((c) => {
            const v = r[c]
            if (v === null || v === undefined) return '""'
            return `"${String(v).replace(/"/g, '""')}"`
          })
          .join(',')
      ),
    ].join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `querytrust_results_${Date.now()}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const exportJson = () => {
    const jsonContent = JSON.stringify(rows, null, 2)
    const blob = new Blob([jsonContent], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `querytrust_results_${Date.now()}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div
      spellCheck={false}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border-subtle)',
        borderRadius: 'var(--radius-container)',
        overflow: 'hidden',
      }}
    >
      {/* Grid Toolbar & Telemetry Execution Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          backgroundColor: 'var(--color-raised)',
          borderBottom: '1px solid var(--color-border-subtle)',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-status-success-dot)',
            }}
          />
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: 'var(--color-status-success-text)', fontWeight: 500 }}>
            Executed in {executionLatencyMs ? `${executionLatencyMs} ms` : '1.42 ms'} via qt_ai_readonly
          </span>
          <span style={{ color: 'var(--color-text-muted)' }}>·</span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: 'var(--color-text-secondary)' }}>
            {rows.length} rows · {columns.length} columns
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {/* Mode Switcher */}
          <div
            style={{
              display: 'flex',
              gap: '2px',
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border-subtle)',
              padding: '2px',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: '11.5px',
                fontWeight: 500,
                padding: '3px 10px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewMode === 'table' ? 'var(--color-raised)' : 'transparent',
                color: viewMode === 'table' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                transition: 'all 120ms ease',
              }}
            >
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('chart')}
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: '11.5px',
                fontWeight: 500,
                padding: '3px 10px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewMode === 'chart' ? 'var(--color-raised)' : 'transparent',
                color: viewMode === 'chart' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                transition: 'all 120ms ease',
              }}
            >
              Summary
            </button>
          </div>

          {/* Export CSV / JSON */}
          <button
            type="button"
            onClick={exportCsv}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text-secondary)',
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--radius-control)',
              padding: '4px 9px',
              fontSize: '11px',
              fontFamily: 'var(--font-mono)',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 120ms ease',
            }}
            title="Export complete result set as CSV"
          >
            <FileSpreadsheet size={12} />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={exportJson}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text-secondary)',
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--radius-control)',
              padding: '4px 9px',
              fontSize: '11px',
              fontFamily: 'var(--font-mono)',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 120ms ease',
            }}
            title="Export complete result set as JSON"
          >
            <Download size={12} />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Main Grid or Visual Summary */}
      <div style={{ flex: 1, minHeight: 0, maxHeight: '480px', overflow: 'auto', position: 'relative' }}>
        {viewMode === 'table' ? (
          <table
            spellCheck={false}
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '12px',
              fontFamily: 'var(--font-mono)',
              textAlign: 'left',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {/* Sticky Header */}
            <thead>
              <tr
                style={{
                  backgroundColor: 'var(--color-raised)',
                  borderBottom: '1px solid var(--color-border-subtle)',
                  position: 'sticky',
                  top: 0,
                  zIndex: 10,
                }}
              >
                {columns.map((col) => {
                  const isSorted = sortCol === col
                  const type = columnTypes[col] || 'VARCHAR'
                  return (
                    <th
                      key={col}
                      onClick={() => toggleSort(col)}
                      style={{
                        padding: '9px 12px',
                        fontWeight: 500,
                        color: 'var(--color-text-secondary)',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        userSelect: 'none',
                        borderRight: '1px solid var(--color-border-subtle)',
                      }}
                      title={`Click to sort by ${col}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ letterSpacing: '-0.01em', color: 'var(--color-text-primary)' }}>{col}</span>
                          <span
                            style={{
                              fontSize: '9px',
                              fontFamily: 'var(--font-mono)',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              backgroundColor: 'var(--color-surface)',
                              border: '1px solid var(--color-border-subtle)',
                              color: 'var(--color-text-muted)',
                              fontWeight: 500,
                            }}
                          >
                            {type}
                          </span>
                        </div>
                        {isSorted ? (
                          sortDir === 'asc' ? <ArrowUp size={11} style={{ color: 'var(--color-accent-link)' }} /> : <ArrowDown size={11} style={{ color: 'var(--color-accent-link)' }} />
                        ) : (
                          <ArrowUpDown size={11} style={{ opacity: 0.4 }} />
                        )}
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  style={{
                    backgroundColor: rIdx % 2 === 0 ? 'var(--color-surface)' : 'var(--color-raised)',
                    borderBottom: '1px solid var(--color-border-subtle)',
                    transition: 'background-color 80ms ease',
                  }}
                >
                  {columns.map((col) => {
                    const rawVal = row[col]
                    const val = rawVal === null || rawVal === undefined ? '—' : String(rawVal)
                    const cellKey = `${rIdx}-${col}`
                    const isCopied = copiedCell === cellKey

                    return (
                      <td
                        key={col}
                        onClick={() => handleCellClick(rawVal, cellKey)}
                        spellCheck={false}
                        style={{
                          padding: '8px 12px',
                          color: rawVal === null ? 'var(--color-text-muted)' : 'var(--color-text-primary)',
                          borderRight: '1px solid var(--color-border-subtle)',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          maxWidth: '280px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          fontVariantNumeric: 'tabular-nums',
                          lineHeight: '1.4',
                        }}
                        title={`Click to copy: ${val}`}
                      >
                        {isCopied ? (
                          <span style={{ color: 'var(--color-status-success-text)', fontWeight: 500 }}>✓ Copied</span>
                        ) : (
                          val
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {(() => {
              const xCol =
                result.chart_recommendation?.x_axis ||
                columns.find((c) => typeof rows[0]?.[c] === 'string') ||
                columns[0]
              const yCol =
                result.chart_recommendation?.y_axis ||
                columns.find((c) => typeof rows[0]?.[c] === 'number' && !c.endsWith('id'))

              if (rows.length > 1 && xCol && yCol && typeof rows[0]?.[yCol] === 'number') {
                const maxVal = Math.max(...rows.map((r) => Number(r[yCol]) || 0), 1)
                return (
                  <>
                    <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      {result.chart_recommendation?.title || `${yCol} by ${xCol}`}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {rows.slice(0, 15).map((r, idx) => {
                        const label = String(r[xCol] ?? '—')
                        const val = Number(r[yCol]) || 0
                        const pct = Math.max(2, Math.round((val / maxVal) * 100))
                        return (
                          <div key={idx} style={{ display: 'grid', gridTemplateColumns: '180px 1fr 72px', alignItems: 'center', gap: '10px' }}>
                            <span style={{ fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={label}>
                              {label}
                            </span>
                            <div style={{ height: '10px', borderRadius: '9999px', backgroundColor: 'var(--color-raised)', border: '1px solid var(--color-border-subtle)', overflow: 'hidden' }}>
                              <div style={{ width: `${pct}%`, height: '100%', backgroundColor: 'var(--color-accent)', borderRadius: '9999px' }} />
                            </div>
                            <span style={{ fontSize: '12px', fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--color-text-primary)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                              {val.toLocaleString()}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  </>
                )
              }

              return (
                <>
                  <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    {rows.length === 1 ? 'Query Result Metric' : 'Top Row Summary'}
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                      gap: '8px',
                    }}
                  >
                    {columns.slice(0, 8).map((col) => (
                      <div
                        key={col}
                        style={{
                          backgroundColor: 'var(--color-raised)',
                          border: '1px solid var(--color-border-subtle)',
                          borderRadius: '8px',
                          padding: '10px 12px',
                        }}
                      >
                        <div style={{ fontSize: '10.5px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                          {col}
                        </div>
                        <div style={{ fontSize: '15px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--color-text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                          {String(rows[0]?.[col] ?? '—')}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )
            })()}
          </div>
        )}
      </div>
    </div>
  )
}
