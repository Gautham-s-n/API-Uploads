import React, { useState, useRef, useEffect } from 'react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { 
  UploadCloud, 
  Play, 
  Pause, 
  XOctagon, 
  Trash2, 
  Terminal, 
  Activity, 
  Download, 
  RefreshCw, 
  AlertTriangle,
  FileSpreadsheet
} from 'lucide-react';
import TokenManager from '../common/TokenManager';
import { makeApiRequestWithRetry } from '../common/api';
import { 
  cleanAndValidateRows, 
  formatBytes, 
  formatTime, 
  groupBy
} from '../common/utils';
import type { 
  RecordRow, 
  ProcessResult, 
  LogEntry 
} from '../common/utils';

interface BatchUpdatePageProps {
  tokenManager: TokenManager;
}

export default function BatchUpdatePage({ tokenManager }: BatchUpdatePageProps) {
  // File state
  const [fileInfo, setFileInfo] = useState<{ name: string; size: string; count: number } | null>(null);
  const [parsedRecords, setParsedRecords] = useState<RecordRow[]>([]);
  const [duplicatesCount, setDuplicatesCount] = useState(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);

  // Settings
  const [maxWorkers, setMaxWorkers] = useState(5);
  const [maxVersionConflicts, setMaxVersionConflicts] = useState(3);
  const [retryDelay, setRetryDelay] = useState(2);

  // Execution state
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [processedCount, setProcessedCount] = useState(0);
  const [successRecords, setSuccessRecords] = useState<ProcessResult[]>([]);
  const [failedRecords, setFailedRecords] = useState<ProcessResult[]>([]);
  const [currentProcessingDate, setCurrentProcessingDate] = useState<string>('');

  // Performance timer state
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [throughput, setThroughput] = useState(0); // records per minute

  // Console Log state
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const consoleEndRef = useRef<HTMLDivElement>(null);

  // Abort/Pause references
  const abortRef = useRef<boolean>(false);
  const pauseRef = useRef<boolean>(false);

  useEffect(() => {
    if (consoleEndRef.current) {
      consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isRunning && !isPaused && startTime) {
      timer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        setElapsedTime(elapsed);
        
        if (elapsed > 0 && processedCount > 0) {
          const recordsPerMin = Math.round((processedCount / elapsed) * 60);
          setThroughput(recordsPerMin);
        }
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [isRunning, isPaused, startTime, processedCount]);

  const addLog = (message: string, type: 'info' | 'warning' | 'error' | 'success' = 'info') => {
    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0];
    setLogs(prev => [...prev, { timestamp: timeStr, message, type }]);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) parseFile(file);
  };

  const parseFile = (file: File) => {
    const name = file.name;
    const size = file.size;

    const onComplete = (rawRows: any[]) => {
      const { validRows, duplicatesCount: dupes, error } = cleanAndValidateRows(rawRows);
      
      if (error) {
        setFileError(error);
        addLog(`File upload error: ${error}`, 'error');
        return;
      }

      setParsedRecords(validRows);
      setDuplicatesCount(dupes);
      setFileInfo({ name, size: formatBytes(size), count: validRows.length });
      setFileError(null);
      addLog(`Loaded file "${name}" - ${validRows.length} valid records, ${dupes} duplicates removed.`, 'info');
    };

    if (name.endsWith('.csv')) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => onComplete(results.data),
        error: (err) => {
          setFileError(`CSV error: ${err.message}`);
          addLog(`Failed to parse CSV: ${err.message}`, 'error');
        }
      });
    } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const worksheet = workbook.Sheets[workbook.SheetNames[0]];
          const json = XLSX.utils.sheet_to_json(worksheet);
          onComplete(json);
        } catch (err: any) {
          setFileError(`Excel error: ${err.message}`);
          addLog(`Failed to parse Excel: ${err.message}`, 'error');
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      setFileError('Unsupported file type. Please upload a CSV or Excel sheet.');
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(e.type === "dragenter" || e.type === "dragover");
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) parseFile(file);
  };

  const handleStartProcess = async () => {
    if (parsedRecords.length === 0) return;

    setIsRunning(true);
    setIsPaused(false);
    setProcessedCount(0);
    setSuccessRecords([]);
    setFailedRecords([]);
    setElapsedTime(0);
    setThroughput(0);
    setStartTime(Date.now());
    abortRef.current = false;
    pauseRef.current = false;

    addLog(`Initiating batch run. Items count: ${parsedRecords.length}`, 'info');

    // Date-Sequential constraint grouping
    const dateGroups = groupBy(parsedRecords, r => r.attendanceDate);
    const sortedDates = Object.keys(dateGroups).sort();
    addLog(`Split records into ${sortedDates.length} distinct dates. Starting sequential run...`, 'info');

    let successAcc: ProcessResult[] = [];
    let failedAcc: ProcessResult[] = [];
    let totalProcessed = 0;

    for (const dateVal of sortedDates) {
      if (abortRef.current) break;

      setCurrentProcessingDate(dateVal);
      const groupRows = dateGroups[dateVal];
      addLog(`📅 Date: ${dateVal} - Queueing ${groupRows.length} tasks concurrently`, 'info');

      let index = 0;
      const workersList: Promise<void>[] = [];

      const worker = async () => {
        while (index < groupRows.length && !abortRef.current) {
          // Pause wait loop
          while (pauseRef.current && !abortRef.current) {
            await new Promise(r => setTimeout(r, 200));
          }

          const record = groupRows[index++];
          if (!record) break;

          const result = await processSingleRecord(record);

          if (result.status === 'success') {
            successAcc.push({ ...record });
            setSuccessRecords([...successAcc]);
          } else {
            failedAcc.push({ ...record, error: result.error });
            setFailedRecords([...failedAcc]);
          }

          totalProcessed++;
          setProcessedCount(totalProcessed);
        }
      };

      // Concurrent slots limits
      const poolWorkers = Math.min(maxWorkers, groupRows.length);
      for (let i = 0; i < poolWorkers; i++) {
        workersList.push(worker());
      }

      await Promise.all(workersList);
    }

    setIsRunning(false);
    setCurrentProcessingDate('');

    if (abortRef.current) {
      addLog("🛑 Processing terminated by operator.", "error");
    } else {
      addLog(`🎉 Batch complete. Total success: ${successAcc.length} | Failures: ${failedAcc.length}`, 'success');
    }
  };

  const processSingleRecord = async (
    row: RecordRow
  ): Promise<{ status: 'success' | 'failed'; error?: string }> => {
    const externalNumber = row.externalNumber;
    const attendanceDate = row.attendanceDate;
    const paycodeIdRaw = row.paycode_id;

    const paycodeId = parseInt(paycodeIdRaw, 10);
    if (isNaN(paycodeId)) {
      addLog(`❌ Emp: ${externalNumber} | Date: ${attendanceDate} | Invalid paycode integer: ${paycodeIdRaw}`, 'error');
      return { status: 'failed', error: 'Invalid paycode_id format' };
    }

    // Version conflict retry loop
    for (let vcAttempt = 0; vcAttempt < maxVersionConflicts; vcAttempt++) {
      if (abortRef.current) return { status: 'failed', error: 'Aborted' };

      // 1. Fetch current version
      const fetchResponse = await makeApiRequestWithRetry(
        '/api/proxy/timecards',
        'GET',
        { startDate: attendanceDate, endDate: attendanceDate, externalNumber },
        null,
        tokenManager,
        3,
        retryDelay,
        (msg, type) => addLog(msg, type)
      );

      if (!fetchResponse.ok) {
        const err = fetchResponse.error || `HTTP ${fetchResponse.status}`;
        addLog(`❌ Emp: ${externalNumber} | Date: ${attendanceDate} | Fetch failed: ${err}`, 'error');
        return { status: 'failed', error: err };
      }

      const cards = fetchResponse.data;
      if (!cards || cards.length === 0 || !cards[0].entries || cards[0].entries.length === 0) {
        addLog(`❌ Emp: ${externalNumber} | Date: ${attendanceDate} | Timecard not found for given date`, 'error');
        return { status: 'failed', error: 'No timecard for given date' };
      }

      // 2. Submit paycode update with fetched version identifier
      const entry = cards[0].entries[0];
      const payload = {
        attendanceDate: cards[0].attendanceDate,
        entries: [
          {
            index: entry.index || 0,
            employee: { id: entry.employee.id },
            attendancePaycode: {
              employee: { id: entry.employee.id },
              attendanceDate: cards[0].attendanceDate,
              paycode: { id: paycodeId },
              version: entry.attendancePaycode?.version || 0
            }
          }
        ]
      };

      const updateResponse = await makeApiRequestWithRetry(
        '/api/proxy/timecards',
        'POST',
        null,
        payload,
        tokenManager,
        3,
        retryDelay,
        (msg, type) => addLog(msg, type)
      );

      if (updateResponse.ok) {
        return { status: 'success' };
      }

      // Check version conflict signature
      const isConflict = updateResponse.status === 400 && 
        updateResponse.data && 
        updateResponse.data.violations &&
        updateResponse.data.violations.some((v: any) => 
          v.message && v.message.toLowerCase().includes('out of date')
        );

      if (isConflict) {
        if (vcAttempt < maxVersionConflicts - 1) {
          addLog(`🔄 Version stale for Emp: ${externalNumber} | Date: ${attendanceDate}. Re-fetching (Attempt ${vcAttempt + 1}/${maxVersionConflicts})`, 'warning');
          continue; // Loops to re-fetch and submit fresh POST
        } else {
          addLog(`❌ Version lock unresolved after ${maxVersionConflicts} retries | Emp: ${externalNumber}`, 'error');
          return { status: 'failed', error: `Stale version conflict (stuck after ${maxVersionConflicts} updates)` };
        }
      }

      const errBody = typeof updateResponse.data === 'object' 
        ? JSON.stringify(updateResponse.data) 
        : updateResponse.data;

      addLog(`❌ Emp: ${externalNumber} | Date: ${attendanceDate} | Write failed (HTTP ${updateResponse.status}): ${errBody}`, 'error');
      return { status: 'failed', error: `HTTP ${updateResponse.status}: ${errBody}` };
    }

    return { status: 'failed', error: 'Loop limit error' };
  };

  const handlePause = () => {
    const nextState = !isPaused;
    setIsPaused(nextState);
    pauseRef.current = nextState;
    addLog(nextState ? "⏸ Batch process paused." : "▶ Batch process resumed.", "warning");
  };

  const handleAbort = () => {
    if (window.confirm("Abort batch execution? Current requests will finish but no new ones will start.")) {
      abortRef.current = true;
      setIsRunning(false);
      setIsPaused(false);
      pauseRef.current = false;
      addLog("🛑 Terminating workers...", "error");
    }
  };

  const handleRetryFailures = () => {
    if (failedRecords.length === 0) return;
    const failedRows: RecordRow[] = failedRecords.map(f => ({
      externalNumber: f.externalNumber,
      attendanceDate: f.attendanceDate,
      paycode_id: f.paycode_id
    }));

    setParsedRecords(failedRows);
    setFileInfo(prev => prev ? { ...prev, count: failedRows.length } : null);
    setSuccessRecords([]);
    setFailedRecords([]);
    setProcessedCount(0);
    setElapsedTime(0);
    setThroughput(0);
    addLog(`Reloaded ${failedRows.length} failures for retry run.`, 'info');
  };

  const downloadReport = (recordsList: ProcessResult[], filename: string) => {
    const csv = Papa.unparse(recordsList);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const el = document.createElement("a");
    el.href = url;
    el.download = filename;
    el.click();
  };

  // Graph/ETA values
  const totalCount = parsedRecords.length;
  const successPct = totalCount > 0 ? (successRecords.length / totalCount) * 100 : 0;
  const failedPct = totalCount > 0 ? (failedRecords.length / totalCount) * 100 : 0;
  const remainingCount = totalCount - processedCount;
  const etaSeconds = throughput > 0 ? Math.round((remainingCount / throughput) * 60) : 0;

  const downloadTemplate = async () => {
    addLog('Fetching active paycodes from BeeForce for reference sheet...', 'info');
    let paycodesList: any[] = [];
    try {
      const response = await makeApiRequestWithRetry(
        '/api/proxy/paycodes',
        'GET',
        null,
        null,
        tokenManager,
        2,
        1,
        (msg, type) => addLog(msg, type)
      );

      if (response.ok && response.data) {
        let extractedList: any[] = [];
        if (Array.isArray(response.data)) {
          extractedList = response.data;
        } else if (Array.isArray(response.data.content)) {
          extractedList = response.data.content;
        } else if (typeof response.data === 'object') {
          const arrayProp = Object.values(response.data).find(val => Array.isArray(val));
          if (arrayProp) {
            extractedList = arrayProp as any[];
          }
        }
        paycodesList = extractedList;
        addLog(`✅ Successfully fetched ${paycodesList.length} active paycodes.`, 'success');
      } else {
        const errorDetail = response.error || (typeof response.data === 'object' ? JSON.stringify(response.data) : response.data);
        addLog(`⚠️ Could not fetch dynamic paycodes: ${errorDetail}. Reference sheet will be empty.`, 'warning');
      }
    } catch (err: any) {
      addLog(`⚠️ Error loading paycodes: ${err.message || err}. Reference sheet will be empty.`, 'warning');
    }

    // Generate Sheet 1 (Template) with headers only (no sample rows)
    const ws = XLSX.utils.aoa_to_sheet([
      ['externalNumber', 'attendanceDate (yyyy-mm-dd)', 'paycode_id']
    ]);
    // Set column widths for readability
    ws['!cols'] = [{ wch: 18 }, { wch: 28 }, { wch: 14 }];

    // Prepare Sheet 2: Reference
    let referenceData = [];
    if (paycodesList.length > 0) {
      referenceData = paycodesList.map(p => ({
        'paycode_id': p.id !== undefined && p.id !== null ? p.id : (p.paycode_id || ''),
        'paycode_name': p.name || p.description || p.code || p.paycode_name || 'N/A'
      }));
    } else {
      referenceData = [
        { 'paycode_id': 'Status', 'paycode_name': 'No active paycodes retrieved. Please ensure you are logged in and refresh.' }
      ];
    }

    const wsRef = XLSX.utils.json_to_sheet(referenceData);
    wsRef['!cols'] = [{ wch: 14 }, { wch: 50 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    XLSX.utils.book_append_sheet(wb, wsRef, 'Paycode Reference');

    XLSX.writeFile(wb, 'paycode_upload_template.xlsx');
    addLog('📄 Template file downloaded: paycode_upload_template.xlsx (Sheet 1: Template, Sheet 2: Paycode Reference)', 'info');
  };

  const errorBreakdown = () => {
    const counts: Record<string, number> = {};
    failedRecords.forEach(f => {
      const msg = f.error || 'Unknown Error';
      const cleanMsg = msg.length > 60 ? msg.substring(0, 60) + '...' : msg;
      counts[cleanMsg] = (counts[cleanMsg] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  };
  const aggregatedErrors = errorBreakdown();

  return (
    <div className="dashboard-grid">
      
      {/* LEFT COLUMN: ANALYTICS & MONITOR */}
      <div className="left-panel">

        <div className="metrics-grid">
          <div className="metric-card success-card">
            <span className="metric-label">Successes</span>
            <span className="metric-value">{successRecords.length}</span>
          </div>
          <div className="metric-card failed-card">
            <span className="metric-label">Failures</span>
            <span className="metric-value">{failedRecords.length}</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">Throughput</span>
            <span className="metric-value metric-value-sm">
              {throughput} <span className="metric-unit">rec/m</span>
            </span>
          </div>
          <div className="metric-card">
            <span className="metric-label">{isRunning ? 'Est. Time Left' : 'Elapsed Time'}</span>
            <span className="metric-value metric-value-sm">
              {isRunning ? formatTime(etaSeconds) : formatTime(elapsedTime)}
            </span>
          </div>
        </div>

        <div className="monitor-grid">
          <div className="console-panel">
            <div className="console-header">
              <Terminal size={14} />
              <span>Operator Console</span>
              <button
                className="btn btn-secondary console-clear-btn"
                onClick={() => { setLogs([]); addLog("Console logs wiped.", "info"); }}
                disabled={logs.length === 0}
                title="Clear Console"
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div className="console-body">
              {logs.length === 0 ? (
                <div className="console-empty">
                  <Terminal size={20} />
                  <span>Console logs will display here</span>
                </div>
              ) : (
                logs.map((log, index) => (
                  <div key={index} className="console-row">
                    <span className="console-timestamp">[{log.timestamp}]</span>
                    <span className={`console-row-${log.type}`}>{log.message}</span>
                  </div>
                ))
              )}
              <div ref={consoleEndRef} />
            </div>
          </div>

          <div className="card-panel analytics-panel">
            <div className="card-header">
              <h3 className="card-title">Run Analytics</h3>
            </div>

            <div className="bar-chart-container bar-chart-compact">
              <div className="bar-wrapper">
                <div className="bar-track">
                  <div className="bar-fill success" style={{ height: `${successPct}%` }}></div>
                </div>
                <span className="bar-label">Success ({Math.round(successPct)}%)</span>
              </div>
              <div className="bar-wrapper">
                <div className="bar-track">
                  <div className="bar-fill failed" style={{ height: `${failedPct}%` }}></div>
                </div>
                <span className="bar-label">Failed ({Math.round(failedPct)}%)</span>
              </div>
            </div>

            <div className="analytics-actions">
              <button 
                className="btn btn-secondary" 
                style={{ justifyContent: 'space-between', borderColor: 'var(--success-border)' }}
                onClick={() => downloadReport(successRecords, 'success.csv')}
                disabled={successRecords.length === 0 || isRunning}
              >
                <span>Export success.csv</span>
                <Download size={14} style={{ color: 'var(--success)' }} />
              </button>

              <button 
                className="btn btn-secondary" 
                style={{ justifyContent: 'space-between', borderColor: 'var(--error-border)' }}
                onClick={() => downloadReport(failedRecords, 'failed.csv')}
                disabled={failedRecords.length === 0 || isRunning}
              >
                <span>Export failed.csv</span>
                <Download size={14} style={{ color: 'var(--error)' }} />
              </button>

              <button 
                className="btn btn-secondary analytics-retry-btn"
                onClick={handleRetryFailures}
                disabled={failedRecords.length === 0 || isRunning}
              >
                <RefreshCw size={14} /> Retry Failures Only
              </button>
            </div>

            {aggregatedErrors.length > 0 && (
              <div className="error-aggregation">
                <span className="form-label">Error Type Aggregation</span>
                <div className="error-aggregation-list">
                  {aggregatedErrors.map(([msg, count], i) => {
                    const pct = (count / failedRecords.length) * 100;
                    return (
                      <div key={i} className="error-aggregation-row">
                        <div className="error-aggregation-label">
                          <span title={msg}>{msg}</span>
                          <strong>{count}</strong>
                        </div>
                        <div className="progress-bar-container" style={{ height: '3px' }}>
                          <div className="progress-bar" style={{ width: `${pct}%`, backgroundColor: 'var(--error)', boxShadow: 'none' }}></div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: UPLOADER & CONFIG */}
      <div className="right-panel">
        <div className="card-panel">
          <div className="card-header">
            <h3 className="card-title"><UploadCloud size={16} /> File Source</h3>
            <button
              className="btn btn-secondary"
              onClick={downloadTemplate}
              style={{ padding: '6px 12px', fontSize: '12px' }}
              disabled={isRunning}
            >
              <Download size={14} /> Download Template
            </button>
          </div>

          <div 
            className={`file-dropzone ${isDragActive ? 'active' : ''}`}
            onDragOver={handleDrag}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
            onClick={() => document.getElementById('batchFile')?.click()}
          >
            <input 
              type="file" 
              id="batchFile" 
              accept=".csv, .xlsx, .xls" 
              onChange={handleFileUpload} 
              style={{ display: 'none' }}
              disabled={isRunning}
            />
            <FileSpreadsheet size={32} />
            <p style={{ fontSize: '13px', fontWeight: 500, margin: '4px 0' }}>
              Drag & drop Excel or CSV file
            </p>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Or click here to browse files</span>
          </div>

          {fileError && (
            <div className="alert alert-error">
              <AlertTriangle size={16} className="alert-icon" />
              <div className="alert-content">{fileError}</div>
            </div>
          )}

          {fileInfo && (
            <>
              <div className="file-preview">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%' }}>
                    {fileInfo.name}
                  </strong>
                  <span style={{ color: 'var(--text-muted)' }}>{fileInfo.size}</span>
                </div>
                <div style={{ fontSize: '12px', display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                  <span>Records: <strong>{fileInfo.count}</strong></span>
                  {duplicatesCount > 0 && (
                    <span style={{ color: 'var(--warning)' }}>
                      Duplicates: <strong>{duplicatesCount}</strong>
                    </span>
                  )}
                </div>
              </div>

              {/* Compact Execution Controls and Progress Bar */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '1px solid var(--border-default)', paddingTop: '16px', marginTop: '4px' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {!isRunning ? (
                    <button 
                      className="btn btn-primary" 
                      style={{ flex: 1, padding: '8px 12px', fontSize: '12px', height: '36px' }}
                      onClick={handleStartProcess}
                      disabled={parsedRecords.length === 0}
                    >
                      <Play size={14} /> Start Updates
                    </button>
                  ) : (
                    <>
                      <button 
                        className={`btn ${isPaused ? 'btn-success' : 'btn-secondary'}`}
                        style={{ flex: 1, padding: '8px 12px', fontSize: '12px', height: '36px' }}
                        onClick={handlePause}
                      >
                        {isPaused ? <Play size={14} /> : <Pause size={14} />}
                        {isPaused ? 'Resume' : 'Pause'}
                      </button>
                      <button 
                        className="btn btn-danger" 
                        style={{ flex: 1, padding: '8px 12px', fontSize: '12px', height: '36px' }}
                        onClick={handleAbort}
                      >
                        <XOctagon size={14} /> Abort
                      </button>
                    </>
                  )}
                  
                </div>

                {/* Progress bar and status */}
                {totalCount > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-secondary)' }}>
                      <span>Progress: {processedCount}/{totalCount}</span>
                      <span>{Math.round((processedCount / totalCount) * 100)}%</span>
                    </div>
                    <div className="progress-bar-container" style={{ height: '6px' }}>
                      <div className="progress-bar" style={{ width: `${(processedCount / totalCount) * 100}%` }}></div>
                    </div>
                    {currentProcessingDate && (
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', fontWeight: 500 }}>
                        📅 Processing: {currentProcessingDate}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* SETTINGS CARD */}
        <div className="card-panel">
          <div className="card-header">
            <h3 className="card-title"><Activity size={16} /> Performance Tuning</h3>
          </div>

          <div className="slider-group">
            <div className="slider-info">
              <span>Concurrent Workers</span>
              <span className="slider-val">{maxWorkers}</span>
            </div>
            <input 
              type="range" 
              min="1" 
              max="20" 
              value={maxWorkers} 
              onChange={(e) => setMaxWorkers(parseInt(e.target.value))}
              className="slider-input"
              disabled={isRunning && !isPaused}
            />
          </div>

          <div className="slider-group">
            <div className="slider-info">
              <span>Version Retry Limit</span>
              <span className="slider-val">{maxVersionConflicts}</span>
            </div>
            <input 
              type="range" 
              min="1" 
              max="10" 
              value={maxVersionConflicts} 
              onChange={(e) => setMaxVersionConflicts(parseInt(e.target.value))}
              className="slider-input"
              disabled={isRunning && !isPaused}
            />
          </div>

          <div className="slider-group">
            <div className="slider-info">
              <span>API Retry Delay</span>
              <span className="slider-val">{retryDelay}s</span>
            </div>
            <input 
              type="range" 
              min="1" 
              max="10" 
              value={retryDelay} 
              onChange={(e) => setRetryDelay(parseInt(e.target.value))}
              className="slider-input"
              disabled={isRunning && !isPaused}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
