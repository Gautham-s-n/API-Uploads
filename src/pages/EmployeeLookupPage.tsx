import React, { useState } from 'react';
import { 
  User, 
  Calendar, 
  Search, 
  RefreshCw, 
  CheckCircle, 
  AlertTriangle,
  FileText,
  Edit,
  Hash
} from 'lucide-react';
import TokenManager from '../common/TokenManager';
import { makeApiRequestWithRetry } from '../common/api';

interface EmployeeLookupPageProps {
  tokenManager: TokenManager;
}

interface EmployeeDetails {
  id: number;
  firstName: string;
  lastName: string;
  externalNumber: string;
}

interface TimecardEntry {
  index: number;
  employeeId: number;
  paycodeId: number | null;
  paycodeName: string;
  version: number;
}

export default function EmployeeLookupPage({ tokenManager }: EmployeeLookupPageProps) {
  const [externalNumber, setExternalNumber] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(new Date().toISOString().split('T')[0]);
  
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  
  const [employee, setEmployee] = useState<EmployeeDetails | null>(null);
  const [timecard, setTimecard] = useState<{
    id: string;
    date: string;
    entry: TimecardEntry | null;
  } | null>(null);
  const [lookupDone, setLookupDone] = useState(false);

  const [newPaycodeId, setNewPaycodeId] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const [updateSuccess, setUpdateSuccess] = useState(false);

  const [actionLogs, setActionLogs] = useState<string[]>([]);
  
  const addLog = (msg: string) => {
    setActionLogs(prev => [`[${new Date().toTimeString().split(' ')[0]}] ${msg}`, ...prev]);
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!externalNumber || !attendanceDate) {
      setErrorMsg('Please enter both Employee Number and Attendance Date.');
      return;
    }

    setIsLoading(true);
    setErrorMsg('');
    setEmployee(null);
    setTimecard(null);
    setLookupDone(false);
    setUpdateSuccess(false);
    setUpdateError('');
    setActionLogs([]);

    addLog(`Searching for employee: ${externalNumber}...`);

    try {
      const empResponse = await makeApiRequestWithRetry(
        '/api/proxy/employees',
        'GET',
        { 'externalNumber.equals': externalNumber },
        null,
        tokenManager,
        3,
        2,
        (msg) => addLog(msg)
      );

      if (!empResponse.ok) {
        throw new Error(empResponse.error || `Employee lookup failed (HTTP ${empResponse.status})`);
      }

      const empData = empResponse.data;
      if (!empData || empData.length === 0) {
        addLog(`Employee ${externalNumber} does not exist.`);
        setLookupDone(true);
        return;
      }

      const empDetail = empData[0];
      const empObj: EmployeeDetails = {
        id: empDetail.id,
        firstName: empDetail.firstName || 'N/A',
        lastName: empDetail.lastName || 'N/A',
        externalNumber: empDetail.externalNumber
      };
      setEmployee(empObj);
      addLog(`Employee found: ${empObj.firstName} ${empObj.lastName} (ID: ${empObj.id})`);

      addLog(`Fetching timecard for date: ${attendanceDate}...`);
      const tcResponse = await makeApiRequestWithRetry(
        '/api/proxy/timecards',
        'GET',
        {
          startDate: attendanceDate,
          endDate: attendanceDate,
          externalNumber
        },
        null,
        tokenManager,
        3,
        2,
        (msg) => addLog(msg)
      );

      if (!tcResponse.ok) {
        throw new Error(tcResponse.error || `Timecard fetch failed (HTTP ${tcResponse.status})`);
      }

      const timecards = tcResponse.data;
      if (!timecards || timecards.length === 0 || !timecards[0].entries || timecards[0].entries.length === 0) {
        addLog(`No active timecard entries found for date: ${attendanceDate}.`);
        setTimecard({
          id: '',
          date: attendanceDate,
          entry: null
        });
      } else {
        const tcObj = timecards[0];
        const entryObj = tcObj.entries[0];
        
        const cardObj = {
          id: tcObj.id,
          date: tcObj.attendanceDate,
          entry: {
            index: entryObj.index || 0,
            employeeId: entryObj.employee?.id || empObj.id,
            paycodeId: entryObj.attendancePaycode?.paycode?.id || null,
            paycodeName: entryObj.attendancePaycode?.paycode?.name || 'No Paycode Assigned',
            version: entryObj.attendancePaycode?.version || 0
          }
        };

        setTimecard(cardObj);
        setNewPaycodeId(cardObj.entry.paycodeId ? String(cardObj.entry.paycodeId) : '');
        addLog(`Timecard loaded. Current Paycode ID: ${cardObj.entry.paycodeId || 'None'} (${cardObj.entry.paycodeName})`);
      }

      setLookupDone(true);

    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Lookup failed.';
      setErrorMsg(message);
      addLog(`Error: ${message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdatePaycode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee || !timecard || !timecard.entry) return;
    if (!newPaycodeId) {
      setUpdateError('Please enter a Paycode ID.');
      return;
    }

    const paycodeId = parseInt(newPaycodeId, 10);
    if (isNaN(paycodeId)) {
      setUpdateError('Paycode ID must be an integer.');
      return;
    }

    setIsUpdating(true);
    setUpdateError('');
    setUpdateSuccess(false);
    addLog(`Submitting paycode update (New Paycode ID: ${paycodeId})...`);

    try {
      const payload = {
        attendanceDate: timecard.date,
        entries: [
          {
            index: timecard.entry.index,
            employee: { id: timecard.entry.employeeId },
            attendancePaycode: {
              employee: { id: timecard.entry.employeeId },
              attendanceDate: timecard.date,
              paycode: { id: paycodeId },
              version: timecard.entry.version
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
        2,
        (msg) => addLog(msg)
      );

      if (updateResponse.ok) {
        setUpdateSuccess(true);
        addLog(`Paycode updated successfully to ID: ${paycodeId}!`);
        
        setTimecard({
          ...timecard,
          entry: {
            ...timecard.entry,
            paycodeId: paycodeId,
            paycodeName: `Updated (ID: ${paycodeId})`,
            version: timecard.entry.version + 1
          }
        });
      } else {
        const errorDetail = typeof updateResponse.data === 'object'
          ? JSON.stringify(updateResponse.data)
          : updateResponse.data;
        throw new Error(errorDetail || `HTTP ${updateResponse.status}`);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to update paycode.';
      setUpdateError(message);
      addLog(`Update Failed: ${message}`);
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="lookup-grid">

      {/* MAIN: RESULTS + ACTIVITY */}
      <div className="lookup-main">

        {!lookupDone ? (
          <div className="card-panel lookup-welcome">
            <User size={40} className="lookup-welcome-icon" />
            <h4>Single Employee Registry Auditor</h4>
            <p>
              Query the BeeForce database to audit an employee's presence, inspect their timecard records on a specified date, or manually correct paycode IDs.
            </p>
          </div>
        ) : (
          <div className="card-panel">
            <div className="card-header">
              <h3 className="card-title"><User size={16} /> Lookup Results</h3>
            </div>

            {!employee ? (
              <div className="alert alert-error">
                <AlertTriangle size={16} className="alert-icon" />
                <div className="alert-content">
                  <strong>Not Found:</strong> Employee with external number <strong>{externalNumber}</strong> does not exist on the BeeForce platform.
                </div>
              </div>
            ) : (
              <>
                <div className="lookup-data-grid">
                  <div className="data-row">
                    <span className="data-label">Full Name</span>
                    <span className="data-value">{employee.firstName} {employee.lastName}</span>
                  </div>
                  <div className="data-row">
                    <span className="data-label">External ID</span>
                    <span className="data-value">{employee.externalNumber}</span>
                  </div>
                  <div className="data-row">
                    <span className="data-label">SaaS Internal ID</span>
                    <span className="data-value">{employee.id}</span>
                  </div>
                </div>

                <div className="lookup-section-divider">
                  <h4 className="lookup-section-title">Timecard Data for {attendanceDate}</h4>
                  
                  {!timecard || !timecard.entry ? (
                    <div className="alert alert-warning">
                      <AlertTriangle size={16} className="alert-icon" />
                      <div className="alert-content">
                        <strong>No Entry:</strong> No active timecard entries found for this employee on this date. A paycode cannot be applied manually unless an entry exists.
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="lookup-data-grid">
                        <div className="data-row">
                          <span className="data-label">Current Paycode ID</span>
                          <span className="data-value">
                            {timecard.entry.paycodeId !== null ? (
                              <span className="timecard-badge">ID: {timecard.entry.paycodeId}</span>
                            ) : (
                              <span className="text-muted">None</span>
                            )}
                          </span>
                        </div>
                        <div className="data-row">
                          <span className="data-label">Paycode Description</span>
                          <span className="data-value">{timecard.entry.paycodeName}</span>
                        </div>
                        <div className="data-row">
                          <span className="data-label">Object Version</span>
                          <span className="data-value">{timecard.entry.version}</span>
                        </div>
                        <div className="data-row">
                          <span className="data-label">Entry Row Index</span>
                          <span className="data-value">{timecard.entry.index}</span>
                        </div>
                      </div>

                      <form onSubmit={handleUpdatePaycode} className="lookup-update-form">
                        <div className="form-group">
                          <label className="form-label">Update Paycode ID</label>
                          <div className="input-wrapper">
                            <Hash size={16} className="input-icon" />
                            <input 
                              type="text" 
                              className="form-input" 
                              value={newPaycodeId} 
                              onChange={(e) => setNewPaycodeId(e.target.value)} 
                              placeholder="e.g. 5"
                              disabled={isUpdating}
                              required
                            />
                          </div>
                        </div>

                        {updateError && (
                          <div className="alert alert-error">
                            <AlertTriangle size={16} className="alert-icon" />
                            <div className="alert-content">{updateError}</div>
                          </div>
                        )}

                        {updateSuccess && (
                          <div className="alert alert-success">
                            <CheckCircle size={16} className="alert-icon" />
                            <div className="alert-content">
                              <strong>Success!</strong> Timecard paycode has been updated successfully.
                            </div>
                          </div>
                        )}

                        <button 
                          type="submit" 
                          className="btn btn-primary" 
                          disabled={isUpdating || !newPaycodeId}
                        >
                          {isUpdating ? (
                            <>
                              <RefreshCw size={16} className="spin" />
                              Submitting paycode update...
                            </>
                          ) : (
                            <>
                              <Edit size={16} /> Update Timecard Paycode
                            </>
                          )}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        <div className="console-panel lookup-console">
          <div className="console-header">
            <FileText size={14} />
            <span>Activity History</span>
          </div>
          <div className="console-body">
            {actionLogs.length === 0 ? (
              <div className="console-empty">
                <FileText size={18} />
                <span>No queries run yet</span>
              </div>
            ) : (
              actionLogs.map((log, i) => (
                <div key={i} className="console-row console-row-info">{log}</div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* SIDEBAR: SEARCH FORM */}
      <div className="lookup-sidebar">
        <div className="card-panel">
          <div className="card-header">
            <h3 className="card-title"><Search size={16} /> Lookup Queries</h3>
          </div>

          <form onSubmit={handleLookup} className="lookup-search-form">
            <div className="form-group">
              <label className="form-label">Employee Number</label>
              <div className="input-wrapper">
                <User size={16} className="input-icon" />
                <input 
                  type="text" 
                  className="form-input" 
                  value={externalNumber} 
                  onChange={(e) => setExternalNumber(e.target.value)} 
                  disabled={isLoading || isUpdating}
                  placeholder="e.g. 1004"
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Attendance Date</label>
              <div className="input-wrapper">
                <Calendar size={16} className="input-icon" />
                <input 
                  type="date" 
                  className="form-input" 
                  value={attendanceDate} 
                  onChange={(e) => setAttendanceDate(e.target.value)} 
                  disabled={isLoading || isUpdating}
                  required
                />
              </div>
            </div>

            {errorMsg && (
              <div className="alert alert-error">
                <AlertTriangle size={16} className="alert-icon" />
                <div className="alert-content">{errorMsg}</div>
              </div>
            )}

            <button 
              type="submit" 
              className="btn btn-primary lookup-search-btn" 
              disabled={isLoading || isUpdating || !externalNumber}
            >
              {isLoading ? (
                <>
                  <RefreshCw size={16} className="spin" />
                  Verifying records...
                </>
              ) : (
                <>
                  <Search size={16} /> Search Employee & Timecard
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
