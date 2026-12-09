import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  Table, 
  FileSpreadsheet, 
  TrendingUp, 
  Plus, 
  Trash2, 
  Download, 
  Printer, 
  Calendar, 
  DollarSign, 
  Percent, 
  Clock, 
  Award, 
  Users, 
  ArrowUpDown, 
  Copy, 
  Check, 
  RefreshCw, 
  HelpCircle, 
  ChevronRight, 
  ChevronDown, 
  Sparkles,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  Lock,
  Unlock,
  Building,
  RotateCcw,
  Scale
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { 
  EmployeePayType, 
  EmployeeProfitabilityRow, 
  ProfitabilityWeek,
  WeekSummaryTotals 
} from '../types/employeeProfitability';
import { 
  computeEmployeeRow, 
  computeWeekSummary, 
  computeRunningTotals, 
  computeEmployeeRunningTotals, 
  exportWeekToCSV, 
  DEFAULT_PROFITABILITY_WEEKS,
  getNextWednesdayTuesdayPayPeriod,
  removeSampleEmployees,
  rolloverRosterToNewWeek,
  ensureMasterRosterOnAllWeeks
} from '../utils/employeeProfitabilityCalculations';
import { formatCurrency } from '../utils/formatters';
import { printIsolatedDocument } from '../utils/printUtils';
import {
  syncProfitabilityWeeksToCloud,
  subscribeToProfitabilityWeeks,
  subscribeToTechTimeCards
} from '../lib/firestoreSync';
import { FlagHoursReconciliationReport } from './FlagHoursReconciliationReport';
import { TechTimeCardEntry } from '../types/timeCards';
import {
  loadTechTimeCardsFromLocal,
  normalizeTimeCardEntry,
  normalizeTechKey,
  computeCardWeeklyHours,
  applyTimeCardActualHoursToWeeks
} from '../utils/timeCardCalculations';
import { getWedTueWeekPeriodForDate } from '../utils/dailySalesCalculations';

const STORAGE_KEY_PROFITABILITY_WEEKS = 'dealership_employee_profitability_weeks_v5_techs_only';

interface EmployeeProfitabilityLedgerProps {
  onBackToDashboard?: () => void;
}

export const EmployeeProfitabilityLedger: React.FC<EmployeeProfitabilityLedgerProps> = ({ 
  onBackToDashboard 
}) => {
  const { users, lockProfitLedger, openProfitLedgerPasswordModal } = useApp();

  const [timeCards, setTimeCards] = useState<TechTimeCardEntry[]>(() => loadTechTimeCardsFromLocal());
  const latestTimeCardsRef = useRef<TechTimeCardEntry[]>(timeCards);
  useEffect(() => {
    latestTimeCardsRef.current = timeCards;
  }, [timeCards]);

  // Load weeks from persistent storage, ensuring user-added Profitability Ledger employees appear across all weeks
  const [weeks, setWeeks] = useState<ProfitabilityWeek[]>(() => {
    let rawWeeks = DEFAULT_PROFITABILITY_WEEKS;
    try {
      const savedV5 = localStorage.getItem(STORAGE_KEY_PROFITABILITY_WEEKS);
      if (savedV5) {
        const parsed = JSON.parse(savedV5);
        if (Array.isArray(parsed) && parsed.length > 0) {
          rawWeeks = parsed;
        }
      }
    } catch {
      // ignore
    }
    const cleaned = removeSampleEmployees(rawWeeks);
    const syncedRoster = ensureMasterRosterOnAllWeeks(cleaned);
    return applyTimeCardActualHoursToWeeks(syncedRoster, loadTechTimeCardsFromLocal(), {
      includeZeroWhenCardPresent: false,
      skipLockedWeeks: true
    }).weeks;
  });

  // Active view tab: 'SPREADSHEET' | 'COMPARISON' | 'RUNNING_TOTALS' | 'RECONCILIATION'
  const [activeTab, setActiveTab] = useState<'SPREADSHEET' | 'COMPARISON' | 'RUNNING_TOTALS' | 'RECONCILIATION'>('SPREADSHEET');

  // Currently selected week ID
  const [selectedWeekId, setSelectedWeekId] = useState<string>(() => {
    return weeks[0]?.id || '';
  });

  // Search filter inside the active spreadsheet
  const [searchQuery, setSearchQuery] = useState('');

  // Sort state for the spreadsheet
  const [sortField, setSortField] = useState<string>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [sortRefreshTick, setSortRefreshTick] = useState(0);
  const isEditingNameRef = useRef<boolean>(false);
  const lastSortedRowOrderRef = useRef<string[]>([]);
  const [actualHoursDrafts, setActualHoursDrafts] = useState<Record<string, string>>({});
  const [flaggedHoursDrafts, setFlaggedHoursDrafts] = useState<Record<string, string>>({});
  const [holidayPtoDrafts, setHolidayPtoDrafts] = useState<Record<string, string>>({});
  const [payRateDrafts, setPayRateDrafts] = useState<Record<string, string>>({});
  const [guaranteeHoursDrafts, setGuaranteeHoursDrafts] = useState<Record<string, string>>({});
  const [flagRateDrafts, setFlagRateDrafts] = useState<Record<string, string>>({});

  // Comparison specific selector (compare week A vs week B)
  const [compareWeekAId, setCompareWeekAId] = useState<string>(() => weeks[0]?.id || '');
  const [compareWeekBId, setCompareWeekBId] = useState<string>(() => weeks[1]?.id || weeks[0]?.id || '');

  // Auto-save alert toast
  const [saveToast, setSaveToast] = useState<string | null>(null);

  // 5-Minute Inactivity Auto-Lock Security Timer (300 seconds)
  const INACTIVITY_TIMEOUT_SECONDS = 300;
  const [secondsRemaining, setSecondsRemaining] = useState<number>(INACTIVITY_TIMEOUT_SECONDS);

  useEffect(() => {
    const handleUserActivity = () => {
      setSecondsRemaining(INACTIVITY_TIMEOUT_SECONDS);
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach(evt => window.addEventListener(evt, handleUserActivity, { passive: true }));

    const intervalId = setInterval(() => {
      setSecondsRemaining(prev => {
        if (prev <= 1) {
          clearInterval(intervalId);
          lockProfitLedger();
          if (onBackToDashboard) onBackToDashboard();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      events.forEach(evt => window.removeEventListener(evt, handleUserActivity));
      clearInterval(intervalId);
    };
  }, [lockProfitLedger, onBackToDashboard]);

  const focusedInputsRef = useRef<number>(0);
  const pendingCloudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPendingCloudWriteRef = useRef<boolean>(false);
  const inFlightCloudSyncRef = useRef<number>(0);
  const lastLocalEditAtRef = useRef<number>(0);
  const latestWeeksRef = useRef<ProfitabilityWeek[]>(weeks);

  useEffect(() => {
    latestWeeksRef.current = weeks;
  }, [weeks]);

  const flushCloudSync = useCallback(() => {
    if (pendingCloudTimerRef.current) {
      clearTimeout(pendingCloudTimerRef.current);
      pendingCloudTimerRef.current = null;
    }
    if (!hasPendingCloudWriteRef.current) return;
    hasPendingCloudWriteRef.current = false;

    inFlightCloudSyncRef.current += 1;
    lastLocalEditAtRef.current = Date.now();
    Promise.resolve(syncProfitabilityWeeksToCloud(latestWeeksRef.current)).finally(() => {
      inFlightCloudSyncRef.current = Math.max(0, inFlightCloudSyncRef.current - 1);
      lastLocalEditAtRef.current = Date.now();
    });
  }, []);

  useEffect(() => {
    return () => {
      flushCloudSync();
    };
  }, [flushCloudSync]);

  // Helper to persist weeks to LocalStorage and Firestore, ensuring user-entered roster propagation across all weeks
  const saveWeeks = useCallback(
    (updatedWeeks: ProfitabilityWeek[], options?: { immediate?: boolean }) => {
      const cleaned = removeSampleEmployees(updatedWeeks);
      const syncedRoster = ensureMasterRosterOnAllWeeks(cleaned);
      latestWeeksRef.current = syncedRoster;
      setWeeks(syncedRoster);
      try {
        localStorage.setItem(STORAGE_KEY_PROFITABILITY_WEEKS, JSON.stringify(syncedRoster));
      } catch {
        // ignore
      }

      hasPendingCloudWriteRef.current = true;
      lastLocalEditAtRef.current = Date.now();

      if (pendingCloudTimerRef.current) {
        clearTimeout(pendingCloudTimerRef.current);
        pendingCloudTimerRef.current = null;
      }

      if (options?.immediate !== false) {
        flushCloudSync();
      } else {
        pendingCloudTimerRef.current = setTimeout(() => {
          flushCloudSync();
        }, 500);
      }
    },
    [flushCloudSync]
  );

  // Real-time listener for Firestore Profitability Ledger changes without clobbering active typing
  useEffect(() => {
    const unsubscribe = subscribeToProfitabilityWeeks((cloudWeeks) => {
      if (cloudWeeks && Array.isArray(cloudWeeks) && cloudWeeks.length > 0) {
        const now = Date.now();
        if (
          focusedInputsRef.current > 0 ||
          hasPendingCloudWriteRef.current ||
          pendingCloudTimerRef.current !== null ||
          inFlightCloudSyncRef.current > 0 ||
          now - lastLocalEditAtRef.current < 2500
        ) {
          return;
        }
        const cleaned = removeSampleEmployees(cloudWeeks);
        const syncedRoster = ensureMasterRosterOnAllWeeks(cleaned);
        const applied = applyTimeCardActualHoursToWeeks(syncedRoster, latestTimeCardsRef.current, {
          includeZeroWhenCardPresent: false,
          skipLockedWeeks: true
        });
        latestWeeksRef.current = applied.weeks;
        setWeeks(applied.weeks);
        try {
          localStorage.setItem(STORAGE_KEY_PROFITABILITY_WEEKS, JSON.stringify(applied.weeks));
        } catch {
          // ignore
        }
        if (applied.updatedRowsCount > 0) {
          saveWeeks(applied.weeks, { immediate: false });
        }
      }
    });
    return () => unsubscribe();
  }, [saveWeeks]);

  // Real-time listener for Tech Time Cards so each tech's actual hours stay synced
  useEffect(() => {
    const unsubscribe = subscribeToTechTimeCards((cloudCards) => {
      if (cloudCards && Array.isArray(cloudCards)) {
        const normalized = cloudCards
          .map(c => normalizeTimeCardEntry(c))
          .filter((c): c is TechTimeCardEntry => c !== null);
        latestTimeCardsRef.current = normalized;
        setTimeCards(normalized);
      }
    });
    return () => unsubscribe();
  }, []);

  // Automatically reflect saved Tech Time Card hours into unlocked Profit Ledger weeks
  useEffect(() => {
    if (
      focusedInputsRef.current > 0 ||
      hasPendingCloudWriteRef.current ||
      inFlightCloudSyncRef.current > 0
    ) {
      return;
    }
    const applied = applyTimeCardActualHoursToWeeks(latestWeeksRef.current, timeCards, {
      includeZeroWhenCardPresent: false,
      skipLockedWeeks: true
    });
    if (applied.updatedRowsCount > 0) {
      saveWeeks(applied.weeks, { immediate: false });
    }
  }, [timeCards, saveWeeks]);

  // Active week object
  const activeWeek = useMemo(() => {
    return weeks.find(w => w.id === selectedWeekId) || weeks[0] || null;
  }, [weeks, selectedWeekId]);

  // Lookup map of Tech Time Card weekly hours for the active pay period
  const activeWeekTimeCardHoursMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeWeek) return map;
    const weekStart =
      (activeWeek.weekStartDate && activeWeek.weekStartDate.trim()) ||
      getWedTueWeekPeriodForDate(activeWeek.weekEndingDate).startDate;

    timeCards.forEach(card => {
      if (!card || !card.weekStartDate || !card.techName) return;
      const cardStart = getWedTueWeekPeriodForDate(card.weekStartDate).startDate;
      if (cardStart === weekStart) {
        const hrs = computeCardWeeklyHours(card);
        const key = normalizeTechKey(card.techName);
        if (key && hrs > 0) {
          map.set(key, Number(((map.get(key) || 0) + hrs).toFixed(2)));
        }
      }
    });
    return map;
  }, [activeWeek, timeCards]);

  // Compute active week summary
  const activeWeekSummary = useMemo(() => {
    if (!activeWeek) return null;
    return computeWeekSummary(activeWeek);
  }, [activeWeek]);

  // Compute multi-week running totals
  const runningTotals = useMemo(() => {
    return computeRunningTotals(weeks);
  }, [weeks]);

  // Compute employee cumulative records across all weeks
  const employeeCumulativeRecords = useMemo(() => {
    return computeEmployeeRunningTotals(weeks);
  }, [weeks]);

  // Computed and filtered rows for current week
  const computedRows = useMemo(() => {
    if (!activeWeek) return [];
    const list = activeWeek.rows.map(r => 
      computeEmployeeRow(r, activeWeek.defaultBurdenPct)
    );

    let filtered = list;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      filtered = list.filter(r => 
        r.name.toLowerCase().includes(q) || 
        r.role.toLowerCase().includes(q) ||
        r.payType.toLowerCase().includes(q) ||
        (r.notes && r.notes.toLowerCase().includes(q))
      );
    }

    if (isEditingNameRef.current && sortField === 'name' && lastSortedRowOrderRef.current.length > 0) {
      const orderMap = new Map(lastSortedRowOrderRef.current.map((id, idx) => [id, idx]));
      return [...filtered].sort((a, b) => {
        const aIdx = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const bIdx = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        return aIdx - bIdx;
      });
    }

    const sorted = [...filtered].sort((a, b) => {
      let aVal: any = (a as any)[sortField];
      let bVal: any = (b as any)[sortField];
      if (typeof aVal === 'string') {
        aVal = aVal.toLowerCase();
        bVal = (bVal || '').toLowerCase();
      }
      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
    lastSortedRowOrderRef.current = sorted.map(r => r.id);
    return sorted;
  }, [activeWeek, searchQuery, sortField, sortDirection, sortRefreshTick]);

  // Handle updates to a row in the active week
  const handleUpdateRow = (
    rowId: string,
    updates: Partial<EmployeeProfitabilityRow>,
    options?: { immediate?: boolean }
  ) => {
    if (!activeWeek) return;
    const updatedWeeks = latestWeeksRef.current.map(w => {
      if (w.id !== activeWeek.id) return w;
      return {
        ...w,
        updatedAt: new Date().toISOString(),
        rows: w.rows.map(r => r.id === rowId ? { ...r, ...updates } : r)
      };
    });
    saveWeeks(updatedWeeks, options);
  };

  // Add new employee row to active week
  const handleAddRow = () => {
    if (!activeWeek) return;
    const newRow: EmployeeProfitabilityRow = {
      id: `emp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: 'New Employee',
      role: 'Technician',
      payType: 'FLAT_RATE',
      actualHours: 0,
      flaggedHours: 0,
      holidayPtoHours: 0,
      payRate: 30.00,
      laborSales: 0.00,
      grossProfit: 0.00,
      burdenType: 'PERCENT',
      burdenValue: activeWeek.defaultBurdenPct || 10.0,
      notes: ''
    };

    const updatedWeeks = weeks.map(w => {
      if (w.id !== activeWeek.id) return w;
      return {
        ...w,
        updatedAt: new Date().toISOString(),
        rows: [...w.rows, newRow]
      };
    });
    saveWeeks(updatedWeeks);
    triggerSaveToast('Employee added.');
  };

  // Delete an employee row from active week
  const handleDeleteRow = (rowId: string, name: string) => {
    if (!activeWeek) return;
    if (confirm(`Remove ${name || 'this employee'} from this week's spreadsheet?`)) {
      const updatedWeeks = weeks.map(w => {
        if (w.id !== activeWeek.id) return w;
        return {
          ...w,
          updatedAt: new Date().toISOString(),
          rows: w.rows.filter(r => r.id !== rowId)
        };
      });
      saveWeeks(updatedWeeks);
      triggerSaveToast('Employee removed.');
    }
  };

  // Duplicate an employee row in active week
  const handleDuplicateRow = (row: EmployeeProfitabilityRow) => {
    if (!activeWeek) return;
    const clone: EmployeeProfitabilityRow = {
      ...row,
      id: `emp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: `${row.name} (Copy)`
    };
    const updatedWeeks = weeks.map(w => {
      if (w.id !== activeWeek.id) return w;
      return {
        ...w,
        updatedAt: new Date().toISOString(),
        rows: [...w.rows, clone]
      };
    });
    saveWeeks(updatedWeeks);
  };

  // Update sheet-level settings
  const handleUpdateWeekMeta = (updates: Partial<ProfitabilityWeek>) => {
    if (!activeWeek) return;
    const updatedWeeks = weeks.map(w => w.id === activeWeek.id ? { ...w, ...updates, updatedAt: new Date().toISOString() } : w);
    saveWeeks(updatedWeeks);
  };

  // Create a new week (Wednesday to Tuesday payroll cycle), automatically rolling over the employee roster
  const handleCreateNewWeek = () => {
    const newestWeek = weeks[0];
    const { startDate, endDate, label } = getNextWednesdayTuesdayPayPeriod(newestWeek?.weekEndingDate);
    const newWeekId = `week_${endDate.replace(/-/g, '_')}_${Date.now()}`;

    // Inherit employee roster from the current or previous week
    const sourceRows = (activeWeek && activeWeek.rows.length > 0)
      ? activeWeek.rows
      : (weeks.find(w => w.rows.length > 0)?.rows || []);

    const rolledOverRows = rolloverRosterToNewWeek(sourceRows, newWeekId);

    const newWeek: ProfitabilityWeek = {
      id: newWeekId,
      weekStartDate: startDate,
      weekEndingDate: endDate,
      weekLabel: label,
      defaultBurdenPct: activeWeek?.defaultBurdenPct || 10.0,
      rows: rolledOverRows,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      notes: 'Wednesday through Tuesday payroll period'
    };

    const hydratedNewWeek = applyTimeCardActualHoursToWeeks([newWeek], timeCards, {
      includeZeroWhenCardPresent: false,
      skipLockedWeeks: false
    }).weeks[0];

    const updatedWeeks = [hydratedNewWeek, ...weeks];
    saveWeeks(updatedWeeks);
    setSelectedWeekId(newWeekId);
    triggerSaveToast(`Created new pay period with rolled-over roster: ${label}`);
  };

  // Delete current week
  const handleDeleteCurrentWeek = () => {
    if (!activeWeek) return;
    if (weeks.length <= 1) {
      alert('You must have at least one weekly sheet in your ledger.');
      return;
    }
    if (confirm(`Are you sure you want to delete "${activeWeek.weekLabel}"? This action cannot be undone.`)) {
      const remaining = weeks.filter(w => w.id !== activeWeek.id);
      saveWeeks(remaining);
      setSelectedWeekId(remaining[0]?.id || '');
      triggerSaveToast('Week deleted.');
    }
  };



  // Explicit 1-click action to synchronize user-added roster across all weekly sheets
  const handleSyncRosterToAllWeeks = () => {
    const synced = ensureMasterRosterOnAllWeeks(weeks);
    saveWeeks(synced);
    triggerSaveToast('✓ Employee roster synchronized across all weekly pay periods!');
  };

  // Explicit 1-click sync of Tech Time Card actual hours for the active week
  const handleSyncActualHoursFromTimeCards = () => {
    if (!activeWeek) return;
    if (activeWeekTimeCardHoursMap.size === 0) {
      triggerSaveToast(`No saved Time Card hours found for ${activeWeek.weekLabel}.`);
      return;
    }
    const result = applyTimeCardActualHoursToWeeks(latestWeeksRef.current, timeCards, {
      onlyWeekId: activeWeek.id,
      includeZeroWhenCardPresent: true,
      skipLockedWeeks: false
    });
    if (result.updatedRowsCount > 0) {
      saveWeeks(result.weeks);
      triggerSaveToast(`Synced Actual Hours from Time Cards for ${result.updatedRowsCount} technician(s).`);
    } else {
      triggerSaveToast(`Actual Hours already match Time Cards (${result.matchedRowsCount} matched).`);
    }
  };

  // CSV Export download
  const handleExportCSV = () => {
    if (!activeWeek) return;
    const csv = exportWeekToCSV(activeWeek);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Profitability_${activeWeek.weekEndingDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Print Document
  const handlePrint = () => {
    if (!activeWeek) return;
    printIsolatedDocument('profitability-printable-sheet', `Profitability Ledger - ${activeWeek.weekLabel}`);
  };

  const triggerSaveToast = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 3000);
  };

  // Sort click handler
  const handleSortClick = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Comparison weeks
  const weekA = useMemo(() => weeks.find(w => w.id === compareWeekAId) || weeks[0], [weeks, compareWeekAId]);
  const weekB = useMemo(() => weeks.find(w => w.id === compareWeekBId) || weeks[1] || weeks[0], [weeks, compareWeekBId]);
  const summaryA = useMemo(() => weekA ? computeWeekSummary(weekA) : null, [weekA]);
  const summaryB = useMemo(() => weekB ? computeWeekSummary(weekB) : null, [weekB]);

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-100 overflow-hidden text-slate-900">
      
      {/* Top Header & Navigation Bar */}
      <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-600 text-white shadow-xs shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                  Employee Profitability Ledger
                </h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-700/60 uppercase tracking-widest">
                  Independent Spreadsheet
                </span>
                {saveToast && (
                  <span className="text-xs text-emerald-300 font-bold bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-600/50 animate-in fade-in">
                    ✓ {saveToast}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Track Actual vs. Flagged Hours, Salary / Flat Rate / Hourly pay, Labor Sales, and Gross Profit margins.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* View Mode Tabs */}
            <div className="bg-slate-800 p-1 rounded-xl flex items-center border border-slate-700">
              <button
                type="button"
                onClick={() => setActiveTab('SPREADSHEET')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'SPREADSHEET'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Table className="w-3.5 h-3.5" />
                <span>Spreadsheet</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('COMPARISON')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'COMPARISON'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Weekly Compare</span>
                {weeks.length > 1 && (
                  <span className="text-[10px] bg-slate-900 px-1.5 py-0.2 rounded font-mono text-slate-300">
                    {weeks.length} Wks
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('RUNNING_TOTALS')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'RUNNING_TOTALS'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span>Running Totals & YTD</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('RECONCILIATION')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'RECONCILIATION'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span>Flag Hours Audit</span>
              </button>
            </div>

            {/* Header Controls: Inactivity Timer, Lock, Password Settings, and Back */}
            <div className="flex items-center gap-2">
              {/* 5-Min Inactivity Live Timer Badge */}
              <div 
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition-all ${
                  secondsRemaining <= 60 
                    ? 'bg-red-950/90 text-red-200 border-red-500 ring-2 ring-red-500/40 animate-pulse' 
                    : secondsRemaining <= 120
                    ? 'bg-amber-950/70 text-amber-200 border-amber-500/80'
                    : 'bg-slate-900/90 text-emerald-300 border-slate-700/90'
                }`}
                title="Security Auto-Lock: Profit Ledger automatically locks after 5 minutes of inactivity"
              >
                <Clock className={`w-3.5 h-3.5 ${secondsRemaining <= 60 ? 'text-red-400 animate-spin' : 'text-emerald-400'}`} />
                <span>
                  {Math.floor(secondsRemaining / 60)}:{(secondsRemaining % 60).toString().padStart(2, '0')}
                </span>
                <span className="text-[10px] font-sans font-semibold text-slate-400 hidden sm:inline">
                  Auto-Lock
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  lockProfitLedger();
                  if (onBackToDashboard) onBackToDashboard();
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-950/40 hover:bg-red-900/60 text-red-300 hover:text-white border border-red-800/50 transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                title="Lock Profit Ledger immediately"
              >
                <Lock className="w-3.5 h-3.5 text-red-400" />
                <span>Lock</span>
              </button>

              <button
                type="button"
                onClick={openProfitLedgerPasswordModal}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors cursor-pointer flex items-center gap-1.5"
                title="Change Profit Ledger Password"
              >
                <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Password</span>
              </button>

              {onBackToDashboard && (
                <button
                  type="button"
                  onClick={() => {
                    lockProfitLedger();
                    onBackToDashboard();
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors cursor-pointer"
                >
                  ← Back
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        
        {/* ========================================================================= */}
        {/* TAB 1: INTERACTIVE SPREADSHEET                                            */}
        {/* ========================================================================= */}
        {activeTab === 'SPREADSHEET' && activeWeek && activeWeekSummary && (
          <div className="space-y-4">
            
            {/* Sheet Control Bar (Week Selector, New Week, Settings, Export) */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              
              {/* Left: Week Selector & Actions */}
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-500">Pay Period:</span>
                  <select
                    value={selectedWeekId}
                    onChange={(e) => setSelectedWeekId(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-extrabold text-slate-900 cursor-pointer focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  >
                    {weeks.map(w => (
                      <option key={w.id} value={w.id}>
                        {w.weekLabel} ({w.rows.length} Staff)
                      </option>
                    ))}
                  </select>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 hidden sm:inline-flex items-center gap-1">
                    Wed – Tue
                  </span>
                </div>

                {/* Week Action Buttons */}
                <button
                  type="button"
                  onClick={() => handleCreateNewWeek()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
                  title="Create a new week using this week's staff roster and pay rates"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ New Week</span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncActualHoursFromTimeCards}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer"
                  title="Pull each technician's logged weekly hours from Tech Time Cards into Actual Hrs"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Sync Time Card Hrs</span>
                </button>


                {weeks.length > 1 && (
                  <button
                    type="button"
                    onClick={handleDeleteCurrentWeek}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg text-xs font-bold border border-transparent hover:border-red-200 transition-colors cursor-pointer"
                    title="Delete current week from ledger"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Week</span>
                  </button>
                )}
              </div>

              {/* Right: Export & Actions */}
              <div className="flex items-center gap-3 flex-wrap">

                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  title="Download as Microsoft Excel / CSV file"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  title="Print official clean management summary sheet"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </div>

            </div>

            {/* Scorecard KPI Cards for Active Week */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              
              {/* 1. Hours Card */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                  Actual vs Flagged
                </span>
                <div className="text-base sm:text-lg font-black text-slate-900 font-mono mt-0.5">
                  {activeWeekSummary.totalActualHours.toFixed(1)} <span className="text-xs font-normal text-slate-400">/</span> {activeWeekSummary.totalFlaggedHours.toFixed(1)}
                </div>
                <span className="text-[10px] text-slate-500 block">
                  {activeWeekSummary.totalHolidayPtoHours > 0
                    ? `+ ${activeWeekSummary.totalHolidayPtoHours.toFixed(1)}h Hol/PTO (excl. Eff.)`
                    : 'Clock vs. Billable Hrs'}
                </span>
              </div>

              {/* 2. Efficiency Card */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                  Shop Efficiency
                </span>
                <div className={`text-base sm:text-lg font-black font-mono mt-0.5 ${
                  activeWeekSummary.overallEfficiencyPct >= 100 
                    ? 'text-emerald-600' 
                    : activeWeekSummary.overallEfficiencyPct >= 85 
                    ? 'text-blue-600' 
                    : 'text-amber-600'
                }`}>
                  {activeWeekSummary.overallEfficiencyPct.toFixed(1)}%
                </div>
                <span className="text-[10px] text-slate-500">
                  Target: 100%+ (Worked Hrs)
                </span>
              </div>

              {/* 3. Total Payroll */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                  Total Payroll Cost
                </span>
                <div className="text-base sm:text-lg font-black text-rose-600 font-mono mt-0.5">
                  {formatCurrency(activeWeekSummary.totalPayroll)}
                </div>
                <span className="text-[10px] text-slate-500 block">
                  {activeWeekSummary.totalHolidayPtoPay > 0
                    ? `Incl. ${formatCurrency(activeWeekSummary.totalHolidayPtoPay)} Hol/PTO`
                    : 'Wage & Salary Sum'}
                </span>
              </div>

              {/* 4. Total Labor Revenue */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                  Total Revenue
                </span>
                <div className="text-base sm:text-lg font-black text-blue-900 font-mono mt-0.5">
                  {formatCurrency(activeWeekSummary.totalRevenue)}
                </div>
                <span className="text-[10px] text-slate-500">
                  Labor & Parts Produced
                </span>
              </div>

              {/* 5. Effective Labor Rate */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs bg-blue-50/20">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                  Effective Labor Rate
                </span>
                <div className="text-base sm:text-lg font-black text-blue-800 font-mono mt-0.5">
                  ${activeWeekSummary.avgEffectiveLaborRate.toFixed(2)} <span className="text-xs font-normal text-slate-500">/hr</span>
                </div>
                <span className="text-[10px] text-slate-500">
                  Labor Sales ÷ Flagged Hrs
                </span>
              </div>

              {/* 6. Gross Profit */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs bg-emerald-50/20">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                  Gross Profit ($ & %)
                </span>
                <div className="text-base sm:text-lg font-black text-emerald-700 font-mono mt-0.5">
                  {formatCurrency(activeWeekSummary.totalGrossProfit)}
                </div>
                <span className="text-[10px] font-bold text-emerald-800">
                  {activeWeekSummary.overallGrossProfitPct.toFixed(1)}% Margin
                </span>
              </div>

            </div>

            {/* Interactive Spreadsheet Table Container */}
            <div className="bg-white rounded-xl border border-slate-300 shadow-xs overflow-hidden flex flex-col">
              
              {/* Search & Table Actions Header */}
              <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search employee, role, or pay type..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-8 pr-3 py-1 bg-white border border-slate-300 rounded-lg text-xs w-60 sm:w-72 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-xs text-slate-500 hover:text-slate-800"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddRow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Employee Row</span>
                  </button>
                </div>
              </div>

              {/* Scrollable Spreadsheet Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white uppercase text-[10px] font-extrabold tracking-wider border-b border-slate-800 whitespace-nowrap">
                      <th className="py-2.5 px-3 text-center w-10">#</th>
                      <th 
                        className="py-2.5 px-3 cursor-pointer hover:bg-slate-800"
                        onClick={() => handleSortClick('name')}
                      >
                        <div className="flex items-center gap-1">
                          <span>Employee Name</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </div>
                      </th>
                      <th className="py-2.5 px-3">Pay Type</th>
                      <th 
                        className="py-2 px-2 text-right cursor-pointer hover:bg-slate-800 whitespace-normal min-w-[96px]"
                        onClick={() => handleSortClick('actualHours')}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span className="leading-tight text-right">
                            Actual<br />Hrs
                          </span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
                        </div>
                      </th>
                      <th 
                        className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-800"
                        onClick={() => handleSortClick('flaggedHours')}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Flagged Hrs</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </div>
                      </th>
                      <th 
                        className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-800"
                        onClick={() => handleSortClick('holidayPtoHours')}
                        title="Paid Holiday / PTO hours: added to Total Pay at straight time (except Salary), excluded from Shop Efficiency % & Overtime"
                      >
                        <div className="flex items-center justify-end gap-1 text-amber-300">
                          <span>Holiday / PTO</span>
                          <ArrowUpDown className="w-3 h-3 text-amber-400" />
                        </div>
                      </th>
                      <th 
                        className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-800"
                        onClick={() => handleSortClick('efficiencyPct')}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Efficiency %</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </div>
                      </th>
                      <th className="py-2.5 px-3 text-right">Rate of Pay</th>
                      <th 
                        className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-800"
                        onClick={() => handleSortClick('totalPay')}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Total Pay ($)</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </div>
                      </th>
                      <th 
                        className="py-2 px-1.5 text-right cursor-pointer hover:bg-slate-800 whitespace-normal w-24"
                        onClick={() => handleSortClick('laborSales')}
                      >
                        <div className="flex items-center justify-end gap-1 text-emerald-300">
                          <span className="leading-tight text-right">
                            Labor<br />Sales ($)
                          </span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
                        </div>
                      </th>
                      <th 
                        className="py-2 px-1.5 text-right cursor-pointer hover:bg-slate-800 whitespace-normal w-24"
                        onClick={() => handleSortClick('effectiveLaborRate')}
                      >
                        <div className="flex items-center justify-end gap-1 text-blue-300">
                          <span className="leading-tight text-right">
                            Effective Rate<br />($/Billed Hr)
                          </span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
                        </div>
                      </th>
                      <th 
                        className="py-2 px-1.5 text-right cursor-pointer hover:bg-slate-800 whitespace-normal w-24"
                        onClick={() => handleSortClick('grossProfit')}
                      >
                        <div className="flex items-center justify-end gap-1 text-emerald-300">
                          <span className="leading-tight text-right">
                            Gross<br />Profit ($)
                          </span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
                        </div>
                      </th>
                      <th 
                        className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-800"
                        onClick={() => handleSortClick('grossProfitPct')}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Gross %</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </div>
                      </th>
                      <th className="py-2.5 px-3 text-center">Actions</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200">
                    {computedRows.length === 0 ? (
                      <tr>
                        <td colSpan={14} className="py-12 text-center text-slate-500">
                          <p className="font-semibold text-sm">No employees listed in this sheet.</p>
                          <p className="text-xs text-slate-400 mt-1">Click "+ Add Employee Row" or "Sync Names from Staff" above.</p>
                        </td>
                      </tr>
                    ) : (
                      computedRows.map((r, index) => {
                        const isFlatRate = r.payType === 'FLAT_RATE';
                        const isHourly = r.payType === 'HOURLY';
                        const isSalary = r.payType === 'SALARY';
                        const isHourlyPlusFlag = r.payType === 'HOURLY_PLUS_FLAG';
                        const isGuaranteePlusFlag = r.payType === 'GUARANTEE_PLUS_FLAG';

                        return (
                          <tr 
                            key={r.id} 
                            className="hover:bg-blue-50/40 transition-colors whitespace-nowrap group"
                          >
                            {/* # Index */}
                            <td className="py-2 px-3 text-center text-slate-400 font-mono text-[11px]">
                              {index + 1}
                            </td>

                            {/* Employee Name */}
                            <td className="py-1.5 px-2 font-bold text-slate-900 min-w-[160px]">
                              <input
                                type="text"
                                value={r.name}
                                onFocus={() => {
                                  isEditingNameRef.current = true;
                                  focusedInputsRef.current += 1;
                                }}
                                onChange={(e) => handleUpdateRow(r.id, { name: e.target.value }, { immediate: false })}
                                onBlur={() => {
                                  isEditingNameRef.current = false;
                                  focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                  flushCloudSync();
                                  setSortRefreshTick(t => t + 1);
                                }}
                                className="w-full px-2 py-1 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-500 rounded font-bold text-slate-900 focus:outline-hidden"
                                placeholder="Employee Name"
                              />
                            </td>

                            {/* Pay Type Selector (Salary / Flat Rate / Hourly / HR+FLAG / GUAR+FLAG) */}
                            <td className="py-1.5 px-1.5 min-w-[100px]">
                              <select
                                value={r.payType}
                                onChange={(e) => {
                                  const nextType = e.target.value as EmployeePayType;
                                  const updates: Partial<EmployeeProfitabilityRow> = { payType: nextType };
                                  if (nextType === 'GUARANTEE_PLUS_FLAG') {
                                    if (r.guaranteeHours === undefined) updates.guaranteeHours = 28;
                                    if (r.guaranteeBasis === undefined) updates.guaranteeBasis = 'FLAGGED';
                                  }
                                  handleUpdateRow(r.id, updates, { immediate: true });
                                }}
                                className={`px-1.5 py-1 text-xs font-bold rounded border cursor-pointer focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
                                  isSalary 
                                    ? 'bg-purple-50 text-purple-800 border-purple-300' 
                                    : isHourlyPlusFlag
                                    ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                                    : isGuaranteePlusFlag
                                    ? 'bg-teal-50 text-teal-800 border-teal-300'
                                    : isFlatRate 
                                    ? 'bg-blue-50 text-blue-800 border-blue-300' 
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                }`}
                              >
                                <option value="FLAT_RATE">FLAT RATE</option>
                                <option value="HOURLY">HOURLY</option>
                                <option value="HOURLY_PLUS_FLAG">HR+FLAG</option>
                                <option value="GUARANTEE_PLUS_FLAG">GUAR+FLAG</option>
                                <option value="SALARY">SALARY</option>
                              </select>
                            </td>

                            {/* Actual Hours (Clock Hours) */}
                            <td className="py-1.5 px-2 text-right min-w-[96px]">
                              {(() => {
                                const tcHours = activeWeekTimeCardHoursMap.get(normalizeTechKey(r.name));
                                const hasTcHours = tcHours !== undefined && tcHours > 0;
                                const isTcSynced = hasTcHours && Math.abs((Number(r.actualHours) || 0) - tcHours) <= 0.01;
                                return (
                                  <div className="flex items-center justify-end gap-1">
                                    <input
                                      type="number"
                                      step="any"
                                      value={
                                        actualHoursDrafts[r.id] !== undefined
                                          ? actualHoursDrafts[r.id]
                                          : (r.actualHours ? String(r.actualHours) : '')
                                      }
                                      onFocus={() => {
                                        focusedInputsRef.current += 1;
                                        setActualHoursDrafts(prev => ({
                                          ...prev,
                                          [r.id]: r.actualHours ? String(r.actualHours) : ''
                                        }));
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        setActualHoursDrafts(prev => ({ ...prev, [r.id]: raw }));
                                        const parsed = raw.trim() === '' ? 0 : (Number(raw) || 0);
                                        handleUpdateRow(r.id, { actualHours: parsed }, { immediate: false });
                                      }}
                                      onBlur={() => {
                                        focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                        setActualHoursDrafts(prev => {
                                          const next = { ...prev };
                                          delete next[r.id];
                                          return next;
                                        });
                                        flushCloudSync();
                                      }}
                                      aria-label={`Actual hours for ${r.name}`}
                                      className="w-14 px-1.5 py-1 text-right font-mono font-bold bg-white/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-500 rounded text-slate-900 focus:outline-hidden"
                                    />
                                    {hasTcHours && (
                                      isTcSynced ? (
                                        <span
                                          className="text-[9px] font-bold text-emerald-700 shrink-0 select-none"
                                          title={`Synced from Tech Time Card (${tcHours.toFixed(2)} hrs)`}
                                        >
                                          ✓ TC
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            handleUpdateRow(r.id, { actualHours: tcHours }, { immediate: true });
                                            triggerSaveToast(`Updated ${r.name}'s Actual Hrs to ${tcHours.toFixed(2)}h from Time Card.`);
                                          }}
                                          className="text-[9px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 px-1 py-0.5 rounded border border-amber-300 shrink-0 cursor-pointer"
                                          title={`Tech Time Card has ${tcHours.toFixed(2)} hrs — click to apply`}
                                        >
                                          TC: {tcHours.toFixed(1)}h
                                        </button>
                                      )
                                    )}
                                  </div>
                                );
                              })()}
                            </td>

                            {/* Flagged Hours (Billed / Produced) */}
                            <td className="py-1.5 px-2 text-right min-w-[85px]">
                              <input
                                type="number"
                                step="any"
                                value={
                                  flaggedHoursDrafts[r.id] !== undefined
                                    ? flaggedHoursDrafts[r.id]
                                    : (r.flaggedHours ? String(r.flaggedHours) : '')
                                }
                                onFocus={() => {
                                  focusedInputsRef.current += 1;
                                  setFlaggedHoursDrafts(prev => ({
                                    ...prev,
                                    [r.id]: r.flaggedHours ? String(r.flaggedHours) : ''
                                  }));
                                }}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setFlaggedHoursDrafts(prev => ({ ...prev, [r.id]: raw }));
                                  const parsed = raw.trim() === '' ? 0 : (Number(raw) || 0);
                                  handleUpdateRow(r.id, { flaggedHours: parsed }, { immediate: false });
                                }}
                                onBlur={() => {
                                  focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                  setFlaggedHoursDrafts(prev => {
                                    const next = { ...prev };
                                    delete next[r.id];
                                    return next;
                                  });
                                  flushCloudSync();
                                }}
                                aria-label={`Flagged hours for ${r.name}`}
                                className="w-20 px-2 py-1 text-right font-mono font-bold bg-white/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-500 rounded text-slate-900 focus:outline-hidden"
                              />
                            </td>

                            {/* Holiday / PTO Hours (Paid straight time, excluded from Efficiency % & OT) */}
                            <td className="py-1.5 px-2 text-right min-w-[85px]">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={
                                  holidayPtoDrafts[r.id] !== undefined
                                    ? holidayPtoDrafts[r.id]
                                    : (r.holidayPtoHours ? String(r.holidayPtoHours) : '')
                                }
                                onFocus={() => {
                                  focusedInputsRef.current += 1;
                                  setHolidayPtoDrafts(prev => ({
                                    ...prev,
                                    [r.id]: r.holidayPtoHours ? String(r.holidayPtoHours) : ''
                                  }));
                                }}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setHolidayPtoDrafts(prev => ({ ...prev, [r.id]: raw }));
                                  const parsed = raw.trim() === '' ? 0 : Math.max(0, Number(raw) || 0);
                                  handleUpdateRow(r.id, { holidayPtoHours: parsed }, { immediate: false });
                                }}
                                onBlur={() => {
                                  focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                  setHolidayPtoDrafts(prev => {
                                    const next = { ...prev };
                                    delete next[r.id];
                                    return next;
                                  });
                                  flushCloudSync();
                                }}
                                aria-label={`Holiday or PTO hours for ${r.name}`}
                                title={
                                  isSalary || isGuaranteePlusFlag
                                    ? 'Track Holiday/PTO hours (already included in weekly salary/guarantee; excluded from Efficiency %)'
                                    : 'Paid Holiday/PTO hours at straight-time pay rate (excluded from Efficiency % & Overtime)'
                                }
                                className={`w-20 px-2 py-1 text-right font-mono font-bold rounded focus:outline-hidden border ${
                                  r.holidayPtoHours > 0
                                    ? 'bg-amber-50 border-amber-300 text-amber-950 focus:bg-white focus:border-amber-500'
                                    : 'bg-white/70 hover:bg-white focus:bg-white border-slate-200 hover:border-slate-300 focus:border-amber-500 text-slate-900'
                                }`}
                              />
                            </td>

                            {/* Efficiency % (Computed strictly on Worked Actual Hours) */}
                            <td className="py-1.5 px-3 text-right font-mono font-black text-xs min-w-[90px]">
                              <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-bold ${
                                r.efficiencyPct >= 115 
                                  ? 'bg-emerald-100 text-emerald-800' 
                                  : r.efficiencyPct >= 100 
                                  ? 'bg-emerald-50 text-emerald-700' 
                                  : r.efficiencyPct >= 85 
                                  ? 'bg-blue-50 text-blue-700' 
                                  : 'bg-amber-50 text-amber-800'
                              }`}>
                                {r.efficiencyPct.toFixed(1)}%
                              </span>
                            </td>

                            {/* Rate of Pay ($/hr, $/wk, or Base $/hr + Flag $/hr) */}
                            <td className="py-1.5 px-2 text-right min-w-[150px]">
                              {isHourlyPlusFlag ? (
                                <div className="flex flex-col items-end gap-1 text-[11px]">
                                  <div className="flex items-center justify-end gap-1">
                                    <span className="text-slate-500 text-[10px] font-bold">Base: $</span>
                                    <input
                                      type="number"
                                      step="0.5"
                                      value={r.payRate}
                                      onFocus={() => {
                                        focusedInputsRef.current += 1;
                                      }}
                                      onChange={(e) => handleUpdateRow(r.id, { payRate: Number(e.target.value) || 0 }, { immediate: false })}
                                      onBlur={() => {
                                        focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                        flushCloudSync();
                                      }}
                                      className="w-16 px-1.5 py-0.5 text-right font-mono font-bold bg-white focus:bg-white border border-slate-300 focus:border-blue-500 rounded text-slate-900 focus:outline-hidden"
                                      placeholder="0.00"
                                      title="Base hourly pay rate for actual clock hours"
                                    />
                                    <span className="text-[10px] text-slate-500 font-medium">/hr</span>
                                  </div>
                                  <div className="flex items-center justify-end gap-1">
                                    <span className="text-indigo-600 text-[10px] font-bold">+Flag: $</span>
                                    <input
                                      type="number"
                                      step="0.5"
                                      value={r.flagRate ?? 0}
                                      onFocus={() => {
                                        focusedInputsRef.current += 1;
                                      }}
                                      onChange={(e) => handleUpdateRow(r.id, { flagRate: Number(e.target.value) || 0 }, { immediate: false })}
                                      onBlur={() => {
                                        focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                        flushCloudSync();
                                      }}
                                      className="w-16 px-1.5 py-0.5 text-right font-mono font-bold bg-indigo-50/80 focus:bg-white border border-indigo-300 focus:border-indigo-500 rounded text-indigo-900 focus:outline-hidden"
                                      placeholder="0.00"
                                      title="Flag bonus rate per billed/flagged hour"
                                    />
                                    <span className="text-[10px] text-indigo-600 font-bold">/flag</span>
                                  </div>
                                </div>
                              ) : isGuaranteePlusFlag ? (
                                <div className="flex flex-col items-end gap-1 text-[11px]">
                                  <div className="flex items-center justify-end gap-1">
                                    <span className="text-teal-700 text-[10px] font-bold">Guar: $</span>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={
                                        payRateDrafts[r.id] !== undefined
                                          ? payRateDrafts[r.id]
                                          : (r.payRate ? String(r.payRate) : '')
                                      }
                                      onFocus={() => {
                                        focusedInputsRef.current += 1;
                                        setPayRateDrafts(prev => ({
                                          ...prev,
                                          [r.id]: r.payRate ? String(r.payRate) : ''
                                        }));
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        setPayRateDrafts(prev => ({ ...prev, [r.id]: raw }));
                                        const parsed = raw.trim() === '' ? 0 : Math.max(0, Number(raw) || 0);
                                        handleUpdateRow(r.id, { payRate: parsed }, { immediate: false });
                                      }}
                                      onBlur={() => {
                                        focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                        setPayRateDrafts(prev => {
                                          const next = { ...prev };
                                          delete next[r.id];
                                          return next;
                                        });
                                        flushCloudSync();
                                      }}
                                      className="w-16 px-1.5 py-0.5 text-right font-mono font-bold bg-white focus:bg-white border border-teal-300 focus:border-teal-500 rounded text-slate-900 focus:outline-hidden"
                                      placeholder="1500"
                                      title="Weekly guaranteed pay ($)"
                                    />
                                    <span className="text-[10px] text-slate-500 font-medium">/wk</span>
                                  </div>
                                  <div className="flex items-center justify-end gap-1">
                                    <span className="text-slate-500 text-[10px] font-bold">Up to:</span>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={
                                        guaranteeHoursDrafts[r.id] !== undefined
                                          ? guaranteeHoursDrafts[r.id]
                                          : (r.guaranteeHours ? String(r.guaranteeHours) : '')
                                      }
                                      onFocus={() => {
                                        focusedInputsRef.current += 1;
                                        setGuaranteeHoursDrafts(prev => ({
                                          ...prev,
                                          [r.id]: r.guaranteeHours ? String(r.guaranteeHours) : ''
                                        }));
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        setGuaranteeHoursDrafts(prev => ({ ...prev, [r.id]: raw }));
                                        const parsed = raw.trim() === '' ? 0 : Math.max(0, Number(raw) || 0);
                                        handleUpdateRow(r.id, { guaranteeHours: parsed }, { immediate: false });
                                      }}
                                      onBlur={() => {
                                        focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                        setGuaranteeHoursDrafts(prev => {
                                          const next = { ...prev };
                                          delete next[r.id];
                                          return next;
                                        });
                                        flushCloudSync();
                                      }}
                                      className="w-12 px-1 py-0.5 text-right font-mono font-bold bg-white focus:bg-white border border-slate-300 focus:border-teal-500 rounded text-slate-900 focus:outline-hidden"
                                      placeholder="28"
                                      title="Hours covered by the weekly guarantee"
                                    />
                                    <select
                                      value={r.guaranteeBasis === 'ACTUAL' ? 'ACTUAL' : 'FLAGGED'}
                                      onChange={(e) =>
                                        handleUpdateRow(
                                          r.id,
                                          { guaranteeBasis: e.target.value as 'FLAGGED' | 'ACTUAL' },
                                          { immediate: true }
                                        )
                                      }
                                      title="Choose whether the guarantee threshold is measured on Flagged Hours or Actual Clock Hours"
                                      className="px-1 py-0.5 text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-300 rounded cursor-pointer focus:outline-hidden focus:ring-1 focus:ring-teal-500"
                                    >
                                      <option value="FLAGGED">flag</option>
                                      <option value="ACTUAL">act</option>
                                    </select>
                                  </div>
                                  <div className="flex items-center justify-end gap-1">
                                    <span className="text-teal-700 text-[10px] font-bold">Over: $</span>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={
                                        flagRateDrafts[r.id] !== undefined
                                          ? flagRateDrafts[r.id]
                                          : (r.flagRate ? String(r.flagRate) : '')
                                      }
                                      onFocus={() => {
                                        focusedInputsRef.current += 1;
                                        setFlagRateDrafts(prev => ({
                                          ...prev,
                                          [r.id]: r.flagRate ? String(r.flagRate) : ''
                                        }));
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        setFlagRateDrafts(prev => ({ ...prev, [r.id]: raw }));
                                        const parsed = raw.trim() === '' ? 0 : Math.max(0, Number(raw) || 0);
                                        handleUpdateRow(r.id, { flagRate: parsed }, { immediate: false });
                                      }}
                                      onBlur={() => {
                                        focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                        setFlagRateDrafts(prev => {
                                          const next = { ...prev };
                                          delete next[r.id];
                                          return next;
                                        });
                                        flushCloudSync();
                                      }}
                                      className="w-16 px-1.5 py-0.5 text-right font-mono font-bold bg-teal-50/80 focus:bg-white border border-teal-300 focus:border-teal-500 rounded text-teal-900 focus:outline-hidden"
                                      placeholder="40"
                                      title="Rate paid per hour above the guarantee threshold"
                                    />
                                    <span className="text-[10px] text-teal-700 font-bold">/hr</span>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-center justify-end gap-1">
                                  <span className="text-slate-400 text-xs">$</span>
                                  <input
                                    type="number"
                                    step={isSalary ? '50' : '0.5'}
                                    value={r.payRate}
                                    onFocus={() => {
                                      focusedInputsRef.current += 1;
                                    }}
                                    onChange={(e) => handleUpdateRow(r.id, { payRate: Number(e.target.value) || 0 }, { immediate: false })}
                                    onBlur={() => {
                                      focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                      flushCloudSync();
                                    }}
                                    className="w-20 px-2 py-1 text-right font-mono font-bold bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-500 rounded text-slate-900 focus:outline-hidden"
                                  />
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {isSalary ? '/wk' : '/hr'}
                                  </span>
                                </div>
                              )}
                            </td>

                            {/* Total Pay ($ Computed) */}
                            <td className="py-1.5 px-3 text-right font-mono font-bold text-rose-700 text-xs min-w-[95px]">
                              <div>{formatCurrency(r.totalPay)}</div>
                              {isGuaranteePlusFlag && (() => {
                                const basisHrs = r.guaranteeBasis === 'ACTUAL' ? r.actualHours : r.flaggedHours;
                                const thresh = Number(r.guaranteeHours) || 0;
                                return basisHrs > thresh ? (
                                  <div className="text-[10px] font-semibold text-teal-700">
                                    +{(basisHrs - thresh).toFixed(1)}h over
                                  </div>
                                ) : null;
                              })()}
                              {r.holidayPtoPay > 0 && (
                                <div className="text-[10px] font-semibold text-amber-700">
                                  incl. {formatCurrency(r.holidayPtoPay)} hol
                                </div>
                              )}
                            </td>

                            {/* Labor Sales ($ Direct Input) */}
                            <td className="py-1.5 px-1.5 text-right w-24">
                              <div className="flex items-center justify-end gap-0.5">
                                <span className="text-slate-400 text-xs font-semibold">$</span>
                                <input
                                  type="number"
                                  step="10"
                                  value={r.laborSales ?? ''}
                                  onFocus={() => {
                                    focusedInputsRef.current += 1;
                                  }}
                                  onChange={(e) => {
                                    const val = e.target.value === '' ? 0 : Number(e.target.value);
                                    handleUpdateRow(r.id, { laborSales: val }, { immediate: false });
                                  }}
                                  onBlur={() => {
                                    focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                    flushCloudSync();
                                  }}
                                  placeholder="0.00"
                                  className="w-[74px] px-1.5 py-1 text-right font-mono font-bold bg-white/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-500 rounded text-slate-900 focus:outline-hidden"
                                />
                              </div>
                            </td>

                            {/* Effective Labor Rate ($/Billed Hr = Labor Sales / Flagged Hours) */}
                            <td className="py-1.5 px-1.5 text-right font-mono font-bold text-xs w-24">
                              {r.flaggedHours > 0 ? (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-blue-50 text-blue-900 font-black border border-blue-200/80">
                                  ${r.effectiveLaborRate.toFixed(2)}/hr
                                </span>
                              ) : (
                                <span className="text-slate-400 font-normal">--</span>
                              )}
                            </td>

                            {/* Gross Profit ($ Computed: Labor Sales - Total Pay) */}
                            <td className="py-1.5 px-1.5 text-right font-mono font-black text-xs w-24">
                              <span className={r.grossProfit >= 0 ? 'text-emerald-700 font-extrabold' : 'text-rose-600 font-extrabold'}>
                                {formatCurrency(r.grossProfit)}
                              </span>
                            </td>

                            {/* Gross Profit % (Computed) */}
                            <td className="py-1.5 px-3 text-right font-mono font-black text-[11px] min-w-[85px]">
                              <span className={r.grossProfitPct >= 65 ? 'text-emerald-700 font-extrabold' : 'text-amber-700'}>
                                {r.grossProfitPct.toFixed(1)}%
                              </span>
                            </td>

                            {/* Row Action Controls */}
                            <td className="py-1.5 px-2 text-center min-w-[70px]">
                              <div className="flex items-center justify-center gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateRow(r)}
                                  className="p-1 text-slate-500 hover:text-blue-600 rounded hover:bg-slate-200 transition-colors"
                                  title="Duplicate row"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRow(r.id, r.name)}
                                  className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors"
                                  title="Delete row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>

                          </tr>
                        );
                      })
                    )}
                  </tbody>

                  {/* Summary Footer Row */}
                  {computedRows.length > 0 && (
                    <tfoot className="bg-slate-900 text-white font-mono font-bold text-xs border-t-2 border-slate-700 whitespace-nowrap">
                      <tr>
                        <td className="py-3 px-3 text-center text-slate-400">Σ</td>
                        <td className="py-3 px-3 uppercase text-[11px] font-black">
                          WEEK TOTALS ({computedRows.length})
                        </td>
                        <td className="py-3 px-3 text-slate-400">--</td>
                        <td className="py-3 px-2 text-right text-white min-w-[96px]">
                          {activeWeekSummary.totalActualHours.toFixed(1)}h
                        </td>
                        <td className="py-3 px-3 text-right text-white">
                          {activeWeekSummary.totalFlaggedHours.toFixed(1)}h
                        </td>
                        <td className="py-3 px-3 text-right text-amber-300">
                          {activeWeekSummary.totalHolidayPtoHours > 0
                            ? `${activeWeekSummary.totalHolidayPtoHours.toFixed(1)}h`
                            : '0.0h'}
                        </td>
                        <td className="py-3 px-3 text-right text-emerald-400 font-black">
                          {activeWeekSummary.overallEfficiencyPct.toFixed(1)}%
                        </td>
                        <td className="py-3 px-3 text-right text-slate-400">--</td>
                        <td className="py-3 px-3 text-right text-rose-300 font-black">
                          {formatCurrency(activeWeekSummary.totalPayroll)}
                        </td>
                        <td className="py-3 px-1.5 text-right text-white font-black w-24">
                          {formatCurrency(activeWeekSummary.totalRevenue)}
                        </td>
                        <td className="py-3 px-1.5 text-right text-blue-300 font-black w-24">
                          ${activeWeekSummary.avgEffectiveLaborRate.toFixed(2)}/hr
                        </td>
                        <td className="py-3 px-1.5 text-right text-emerald-400 font-black w-24">
                          {formatCurrency(activeWeekSummary.totalGrossProfit)}
                        </td>
                        <td className="py-3 px-3 text-right text-emerald-300 font-black">
                          {activeWeekSummary.overallGrossProfitPct.toFixed(1)}%
                        </td>
                        <td className="py-3 px-3 text-center text-slate-400">--</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {/* Table Bottom Help Footer */}
              <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between text-[11px] text-slate-500 gap-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <span><strong>EFFICIENCY %:</strong> Flagged Hrs ÷ Actual Worked Hrs (excludes Holiday/PTO)</span>
                  <span>•</span>
                  <span><strong>HOLIDAY / PTO:</strong> Paid straight time (included in Salary &amp; Guarantee), excluded from Efficiency % &amp; OT</span>
                  <span>•</span>
                  <span><strong>EFFECTIVE LABOR RATE:</strong> Labor Sales ÷ Flagged Hours</span>
                  <span>•</span>
                  <span><strong>GROSS PROFIT:</strong> Labor Sales − Total Pay</span>
                  <span>•</span>
                  <span><strong>FLAT RATE:</strong> Flagged Hrs × Pay Rate</span>
                  <span>•</span>
                  <span><strong>HOURLY:</strong> Actual Hrs × Pay Rate (1.5x OT after 40h)</span>
                  <span>•</span>
                  <span><strong>HR+FLAG:</strong> (Actual Hrs × Base Rate) + (Flagged Hrs × Flag Rate)</span>
                  <span>•</span>
                  <span><strong>GUAR+FLAG:</strong> Weekly Guarantee + (Flagged or Actual Hrs over Threshold × Over Rate)</span>
                  <span>•</span>
                  <span><strong>SALARY:</strong> Fixed Weekly Base Pay</span>
                </div>

              </div>

            </div>

          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: WEEKLY COMPARISON (SIDE-BY-SIDE & VARIANCES)                       */}
        {/* ========================================================================= */}
        {activeTab === 'COMPARISON' && (
          <div className="space-y-6">
            
            {/* Header info */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Week-Over-Week Comparison & Trends
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Compare weekly labor production, total payroll cost, shop efficiency, and profitability across recorded weeks.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">


                <button
                  type="button"
                  onClick={() => handleCreateNewWeek()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Next Week</span>
                </button>
              </div>
            </div>

            {/* 1. All Weeks Comparative Grid Table */}
            <div className="bg-white rounded-xl border border-slate-300 shadow-xs overflow-hidden">
              <div className="p-3 bg-slate-900 text-white font-bold text-xs flex items-center justify-between">
                <span>Summary Ledger of All Recorded Pay Periods ({weeks.length} Weeks)</span>
                <span className="text-[11px] text-slate-400 font-normal">Click any week to jump to its spreadsheet</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 uppercase text-[10px] font-extrabold border-b border-slate-300 whitespace-nowrap">
                      <th className="py-2.5 px-3">Pay Period</th>
                      <th className="py-2.5 px-3 text-center">Staff Count</th>
                      <th className="py-2.5 px-3 text-right">Actual Hours</th>
                      <th className="py-2.5 px-3 text-right">Flagged Hours</th>
                      <th className="py-2.5 px-3 text-right text-amber-800">Holiday / PTO</th>
                      <th className="py-2.5 px-3 text-right">Efficiency %</th>
                      <th className="py-2.5 px-3 text-right">Total Payroll</th>
                      <th className="py-2.5 px-3 text-right">Total Revenue</th>
                      <th className="py-2.5 px-3 text-right">Gross Profit ($)</th>
                      <th className="py-2.5 px-3 text-right">Gross %</th>
                      <th className="py-2.5 px-3 text-center">Action</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200">
                    {weeks.map((w, idx) => {
                      const summary = computeWeekSummary(w);
                      const prevWeek = weeks[idx + 1] ? computeWeekSummary(weeks[idx + 1]) : null;
                      const flaggedDiff = prevWeek ? summary.totalFlaggedHours - prevWeek.totalFlaggedHours : null;
                      const gpDiff = prevWeek ? summary.totalGrossProfit - prevWeek.totalGrossProfit : null;

                      return (
                        <tr 
                          key={w.id}
                          className={`hover:bg-slate-50 transition-colors whitespace-nowrap ${
                            w.id === selectedWeekId ? 'bg-blue-50/40 font-semibold' : ''
                          }`}
                        >
                          {/* Label */}
                          <td className="py-3 px-3 font-bold text-slate-900">
                            <div className="flex items-center gap-1.5">
                              <span>{w.weekLabel}</span>
                              {w.id === selectedWeekId && (
                                <span className="text-[10px] bg-blue-600 text-white px-1.5 py-0.2 rounded font-bold">
                                  Active
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Staff Count */}
                          <td className="py-3 px-3 text-center font-mono">
                            {summary.employeeCount}
                          </td>

                          {/* Actual Hours */}
                          <td className="py-3 px-3 text-right font-mono">
                            {summary.totalActualHours.toFixed(1)}h
                          </td>

                          {/* Flagged Hours */}
                          <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                            <div className="flex items-center justify-end gap-1">
                              <span>{summary.totalFlaggedHours.toFixed(1)}h</span>
                              {flaggedDiff !== null && (
                                <span className={`text-[10px] font-bold ${flaggedDiff >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                  ({flaggedDiff >= 0 ? `+${flaggedDiff.toFixed(1)}` : flaggedDiff.toFixed(1)})
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Holiday / PTO Hours */}
                          <td className="py-3 px-3 text-right font-mono text-amber-800 font-bold">
                            {summary.totalHolidayPtoHours > 0 ? `${summary.totalHolidayPtoHours.toFixed(1)}h` : '—'}
                          </td>

                          {/* Efficiency % */}
                          <td className="py-3 px-3 text-right font-mono font-black">
                            <span className={summary.overallEfficiencyPct >= 100 ? 'text-emerald-600' : 'text-amber-600'}>
                              {summary.overallEfficiencyPct.toFixed(1)}%
                            </span>
                          </td>

                          {/* Total Payroll */}
                          <td className="py-3 px-3 text-right font-mono text-rose-700 font-bold">
                            {formatCurrency(summary.totalPayroll)}
                          </td>

                          {/* Total Revenue */}
                          <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                            {formatCurrency(summary.totalRevenue)}
                          </td>

                          {/* Gross Profit */}
                          <td className="py-3 px-3 text-right font-mono font-extrabold text-emerald-700">
                            <div className="flex items-center justify-end gap-1">
                              <span>{formatCurrency(summary.totalGrossProfit)}</span>
                              {gpDiff !== null && (
                                <span className={`text-[10px] font-bold ${gpDiff >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                  ({gpDiff >= 0 ? `+${formatCurrency(gpDiff)}` : `-${formatCurrency(Math.abs(gpDiff))}`})
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Gross % */}
                          <td className="py-3 px-3 text-right font-mono font-bold text-emerald-800">
                            {summary.overallGrossProfitPct.toFixed(1)}%
                          </td>

                          {/* Action Button */}
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWeekId(w.id);
                                setActiveTab('SPREADSHEET');
                              }}
                              className="px-2.5 py-1 text-xs font-bold text-blue-700 hover:text-white bg-blue-50 hover:bg-blue-600 rounded border border-blue-200 transition-colors"
                            >
                              Open Sheet
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. Direct Side-by-Side Two-Week Variance Analysis */}
            {weeks.length >= 2 && summaryA && summaryB && (
              <div className="bg-white p-5 rounded-xl border border-slate-300 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 gap-2">
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <ArrowUpDown className="w-4 h-4 text-blue-600" />
                    <span>Side-by-Side Head-to-Head Comparison</span>
                  </h3>

                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-500">Week A:</span>
                      <select 
                        value={compareWeekAId} 
                        onChange={(e) => setCompareWeekAId(e.target.value)}
                        className="px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs font-bold cursor-pointer"
                      >
                        {weeks.map(w => <option key={w.id} value={w.id}>{w.weekLabel}</option>)}
                      </select>
                    </div>

                    <span className="text-slate-400 font-bold">vs</span>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-500">Week B:</span>
                      <select 
                        value={compareWeekBId} 
                        onChange={(e) => setCompareWeekBId(e.target.value)}
                        className="px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs font-bold cursor-pointer"
                      >
                        {weeks.map(w => <option key={w.id} value={w.id}>{w.weekLabel}</option>)}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Variance Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  
                  {/* Flagged Hours Variance */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-black text-slate-500 uppercase block">Flagged Hours Variance</span>
                    <div className="text-lg font-black font-mono mt-1 flex items-baseline gap-1.5">
                      <span>{summaryA.totalFlaggedHours.toFixed(1)}h</span>
                      <span className="text-xs font-normal text-slate-400">vs</span>
                      <span>{summaryB.totalFlaggedHours.toFixed(1)}h</span>
                    </div>
                    <div className={`text-xs font-bold mt-1 ${
                      summaryA.totalFlaggedHours >= summaryB.totalFlaggedHours ? 'text-emerald-600' : 'text-red-500'
                    }`}>
                      {summaryA.totalFlaggedHours >= summaryB.totalFlaggedHours ? '▲' : '▼'} {(summaryA.totalFlaggedHours - summaryB.totalFlaggedHours).toFixed(1)} hrs difference
                    </div>
                  </div>

                  {/* Efficiency Variance */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-black text-slate-500 uppercase block">Efficiency Difference</span>
                    <div className="text-lg font-black font-mono mt-1 flex items-baseline gap-1.5">
                      <span>{summaryA.overallEfficiencyPct.toFixed(1)}%</span>
                      <span className="text-xs font-normal text-slate-400">vs</span>
                      <span>{summaryB.overallEfficiencyPct.toFixed(1)}%</span>
                    </div>
                    <div className={`text-xs font-bold mt-1 ${
                      summaryA.overallEfficiencyPct >= summaryB.overallEfficiencyPct ? 'text-emerald-600' : 'text-red-500'
                    }`}>
                      {summaryA.overallEfficiencyPct >= summaryB.overallEfficiencyPct ? '▲' : '▼'} {(summaryA.overallEfficiencyPct - summaryB.overallEfficiencyPct).toFixed(1)}% difference
                    </div>
                  </div>

                  {/* Gross Profit Variance */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-black text-slate-500 uppercase block">Gross Profit Variance</span>
                    <div className="text-lg font-black font-mono mt-1 flex items-baseline gap-1.5">
                      <span>{formatCurrency(summaryA.totalGrossProfit)}</span>
                      <span className="text-xs font-normal text-slate-400">vs</span>
                      <span>{formatCurrency(summaryB.totalGrossProfit)}</span>
                    </div>
                    <div className={`text-xs font-bold mt-1 ${
                      summaryA.totalGrossProfit >= summaryB.totalGrossProfit ? 'text-emerald-600' : 'text-red-500'
                    }`}>
                      {summaryA.totalGrossProfit >= summaryB.totalGrossProfit ? '▲ +' : '▼ '} {formatCurrency(summaryA.totalGrossProfit - summaryB.totalGrossProfit)}
                    </div>
                  </div>

                  {/* Gross Profit Margin Variance */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-black text-slate-500 uppercase block">Gross Margin Difference</span>
                    <div className="text-lg font-black font-mono mt-1 flex items-baseline gap-1.5">
                      <span>{summaryA.overallGrossProfitPct.toFixed(1)}%</span>
                      <span className="text-xs font-normal text-slate-400">vs</span>
                      <span>{summaryB.overallGrossProfitPct.toFixed(1)}%</span>
                    </div>
                    <div className={`text-xs font-bold mt-1 ${
                      summaryA.overallGrossProfitPct >= summaryB.overallGrossProfitPct ? 'text-emerald-600' : 'text-red-500'
                    }`}>
                      {summaryA.overallGrossProfitPct >= summaryB.overallGrossProfitPct ? '▲ +' : '▼ '} {(summaryA.overallGrossProfitPct - summaryB.overallGrossProfitPct).toFixed(1)}% margin shift
                    </div>
                  </div>

                </div>
              </div>
            )}

          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: RUNNING TOTALS & LIFETIME EMPLOYEE ACCUMULATOR                      */}
        {/* ========================================================================= */}
        {activeTab === 'RUNNING_TOTALS' && (
          <div className="space-y-6">
            
            {/* Top Scoreboard Card */}
            <div className="bg-slate-900 text-white p-5 rounded-2xl shadow-lg border border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-2">
                <div>
                  <h2 className="text-lg font-black tracking-tight text-white flex items-center gap-2">
                    <Award className="w-5 h-5 text-amber-400" />
                    <span>Cumulative Running Totals (YTD / Multi-Week)</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Continuous cumulative production, total wages paid, gross profits generated, and overall blended margin.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">

                  <div className="px-3 py-1 bg-slate-800 rounded-lg text-xs font-mono font-bold text-slate-300 border border-slate-700">
                    {runningTotals.totalWeeksCount} Completed Weeks Recorded
                  </div>
                </div>
              </div>

              {/* Running KPI Totals */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700">
                  <span className="text-[10px] text-slate-400 uppercase font-black block">Cumulative Clock Hrs</span>
                  <div className="text-lg font-mono font-black text-white mt-1">
                    {runningTotals.totalActualHours.toFixed(1)} hrs
                  </div>
                  {runningTotals.totalHolidayPtoHours > 0 && (
                    <span className="text-[10px] text-amber-300 font-bold">
                      + {runningTotals.totalHolidayPtoHours.toFixed(1)}h Hol/PTO
                    </span>
                  )}
                </div>

                <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700">
                  <span className="text-[10px] text-slate-400 uppercase font-black block">Cumulative Flagged Hrs</span>
                  <div className="text-lg font-mono font-black text-amber-400 mt-1">
                    {runningTotals.totalFlaggedHours.toFixed(1)} hrs
                  </div>
                </div>

                <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700">
                  <span className="text-[10px] text-slate-400 uppercase font-black block">Blended Efficiency %</span>
                  <div className="text-lg font-mono font-black text-emerald-400 mt-1">
                    {runningTotals.cumulativeEfficiencyPct.toFixed(1)}%
                  </div>
                </div>

                <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700">
                  <span className="text-[10px] text-slate-400 uppercase font-black block">Cumulative Payroll</span>
                  <div className="text-lg font-mono font-black text-rose-400 mt-1">
                    {formatCurrency(runningTotals.totalPayroll)}
                  </div>
                </div>

                <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700">
                  <span className="text-[10px] text-slate-400 uppercase font-black block">Cumulative Revenue</span>
                  <div className="text-lg font-mono font-black text-blue-300 mt-1">
                    {formatCurrency(runningTotals.totalRevenue)}
                  </div>
                </div>

                <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700">
                  <span className="text-[10px] text-slate-400 uppercase font-black block">Cumulative Gross Profit</span>
                  <div className="text-lg font-mono font-black text-emerald-400 mt-1">
                    {formatCurrency(runningTotals.totalGrossProfit)}
                  </div>
                  <span className="text-[10px] text-emerald-300 font-bold">
                    {runningTotals.cumulativeGrossProfitPct.toFixed(1)}% Margin
                  </span>
                </div>
              </div>
            </div>

            {/* Per-Employee Cumulative Table */}
            <div className="bg-white rounded-xl border border-slate-300 shadow-xs overflow-hidden">
              <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-600" />
                  <span>Individual Employee Lifetime / Multi-Week Totals</span>
                </h3>
                <span className="text-xs text-slate-500">
                  Sorted by Total Gross Profit Generated
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white uppercase text-[10px] font-extrabold tracking-wider border-b border-slate-800 whitespace-nowrap">
                      <th className="py-2.5 px-3">Employee Name</th>
                      <th className="py-2.5 px-3">Pay Type</th>
                      <th className="py-2.5 px-3 text-center">Weeks Logged</th>
                      <th className="py-2.5 px-3 text-right">Total Actual Hrs</th>
                      <th className="py-2.5 px-3 text-right">Total Flagged Hrs</th>
                      <th className="py-2.5 px-3 text-right text-amber-300">Holiday / PTO</th>
                      <th className="py-2.5 px-3 text-right">Avg Efficiency %</th>
                      <th className="py-2.5 px-3 text-right">Total Pay ($)</th>
                      <th className="py-2.5 px-3 text-right">Revenue Produced</th>
                      <th className="py-2.5 px-3 text-right">Gross Profit ($)</th>
                      <th className="py-2.5 px-3 text-right">Gross Margin %</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200">
                    {employeeCumulativeRecords.map((emp) => (
                      <tr key={emp.employeeName} className="hover:bg-slate-50 transition-colors whitespace-nowrap">
                        <td className="py-3 px-3 font-bold text-slate-900">
                          {emp.employeeName}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            emp.payType === 'SALARY' ? 'bg-purple-100 text-purple-800' :
                            emp.payType === 'HOURLY_PLUS_FLAG' ? 'bg-indigo-100 text-indigo-800' :
                            emp.payType === 'GUARANTEE_PLUS_FLAG' ? 'bg-teal-100 text-teal-800' :
                            emp.payType === 'FLAT_RATE' ? 'bg-blue-100 text-blue-800' :
                            'bg-emerald-100 text-emerald-800'
                          }`}>
                            {emp.payType === 'HOURLY_PLUS_FLAG'
                              ? 'HR+FLAG'
                              : emp.payType === 'GUARANTEE_PLUS_FLAG'
                              ? 'GUAR+FLAG'
                              : emp.payType.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-slate-600">
                          {emp.weeksAppeared}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {emp.totalActualHours.toFixed(1)}h
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                          {emp.totalFlaggedHours.toFixed(1)}h
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-amber-800">
                          {emp.totalHolidayPtoHours > 0 ? `${emp.totalHolidayPtoHours.toFixed(1)}h` : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black">
                          <span className={emp.avgEfficiencyPct >= 100 ? 'text-emerald-600' : 'text-amber-600'}>
                            {emp.avgEfficiencyPct.toFixed(1)}%
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-rose-700 font-bold">
                          {formatCurrency(emp.totalPay)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                          {formatCurrency(emp.totalRevenue)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-emerald-700">
                          {formatCurrency(emp.totalGrossProfit)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-emerald-800">
                          {emp.grossProfitPct.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: FLAG HOURS AUDIT (LEDGER VS DAILY RO & SALES TRACKER)              */}
        {/* ========================================================================= */}
        {activeTab === 'RECONCILIATION' && (
          <FlagHoursReconciliationReport weeks={weeks} />
        )}

      </div>

      {/* Hidden Isolated Printable Sheet */}
      {activeWeek && activeWeekSummary && (
        <div id="profitability-printable-sheet" className="hidden">
          <div className="p-8 space-y-6 text-slate-900 font-sans">
            <div className="flex items-center justify-between pb-4 border-b-2 border-slate-900">
              <div>
                <h1 className="text-xl font-black uppercase tracking-tight">Dealership Employee Profitability & Hours Ledger</h1>
                <p className="text-xs text-slate-600 font-medium mt-0.5">{activeWeek.weekLabel} • Payroll Cycle: Wednesday to Tuesday</p>
              </div>
              <div className="text-right text-xs">
                <div>Printed: {new Date().toLocaleDateString()}</div>
              </div>
            </div>

            {/* Scorecard */}
            <div className="grid grid-cols-3 gap-4 p-3 bg-slate-50 border border-slate-300 rounded-lg text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block">Total Hours</span>
                <div className="font-mono font-bold text-sm">
                  {activeWeekSummary.totalActualHours.toFixed(1)} Act / {activeWeekSummary.totalFlaggedHours.toFixed(1)} Flag
                  {activeWeekSummary.totalHolidayPtoHours > 0 ? ` / ${activeWeekSummary.totalHolidayPtoHours.toFixed(1)} Hol` : ''}
                </div>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block">Shop Efficiency</span>
                <div className="font-mono font-bold text-sm text-emerald-700">{activeWeekSummary.overallEfficiencyPct.toFixed(1)}%</div>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block">Total Gross Profit</span>
                <div className="font-mono font-bold text-sm text-emerald-700">{formatCurrency(activeWeekSummary.totalGrossProfit)} ({activeWeekSummary.overallGrossProfitPct.toFixed(1)}%)</div>
              </div>
            </div>

            {/* Table */}
            <table className="w-full text-left text-xs border border-slate-300 divide-y divide-slate-300">
              <thead className="bg-slate-100 font-bold text-[10px] uppercase">
                <tr>
                  <th className="p-2">Employee</th>
                  <th className="p-2">Pay Type</th>
                  <th className="p-2 text-right">Actual Hrs</th>
                  <th className="p-2 text-right">Flagged Hrs</th>
                  <th className="p-2 text-right">Hol / PTO</th>
                  <th className="p-2 text-right">Efficiency %</th>
                  <th className="p-2 text-right">Rate</th>
                  <th className="p-2 text-right">Total Pay</th>
                  <th className="p-2 text-right">Labor Sales</th>
                  <th className="p-2 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeWeek.rows.map(r => {
                  const comp = computeEmployeeRow(r, activeWeek.defaultBurdenPct);
                  return (
                    <tr key={r.id}>
                      <td className="p-2 font-bold">{comp.name}</td>
                      <td className="p-2">
                        {comp.payType === 'HOURLY_PLUS_FLAG'
                          ? 'HR+FLAG'
                          : comp.payType === 'GUARANTEE_PLUS_FLAG'
                          ? 'GUAR+FLAG'
                          : comp.payType}
                      </td>
                      <td className="p-2 text-right font-mono">{comp.actualHours > 0 ? comp.actualHours.toFixed(1) : ''}</td>
                      <td className="p-2 text-right font-mono font-bold">{comp.flaggedHours > 0 ? comp.flaggedHours.toFixed(1) : ''}</td>
                      <td className="p-2 text-right font-mono">{comp.holidayPtoHours > 0 ? comp.holidayPtoHours.toFixed(1) : ''}</td>
                      <td className="p-2 text-right font-mono">{comp.efficiencyPct.toFixed(1)}%</td>
                      <td className="p-2 text-right font-mono">
                        {comp.payType === 'GUARANTEE_PLUS_FLAG'
                          ? `$${comp.payRate.toFixed(0)}/${Number(comp.guaranteeHours) || 0}h ${comp.guaranteeBasis === 'ACTUAL' ? 'act' : 'flag'} +$${(comp.flagRate || 0).toFixed(2)}`
                          : `$${comp.payRate.toFixed(2)}`}
                      </td>
                      <td className="p-2 text-right font-mono">{formatCurrency(comp.totalPay)}</td>
                      <td className="p-2 text-right font-mono">{formatCurrency(comp.totalRevenue)}</td>
                      <td className="p-2 text-right font-mono font-bold">{formatCurrency(comp.grossProfit)} ({comp.grossProfitPct.toFixed(1)}%)</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  );
};
