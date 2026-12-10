import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  BarChart3,
  TrendingUp,
  Calendar,
  Plus,
  Download,
  Search,
  X,
  Layers,
  FileSpreadsheet,
  Hash,
  Minus,
  Clock,
  ArrowLeftRight,
  RefreshCw,
  AlertTriangle
} from 'lucide-react';
import { DailySalesRecord } from '../types/dailySales';
import { TechTimeCardEntry } from '../types/timeCards';
import {
  computeDailyTotals,
  groupRecordsByWedTueWeeks,
  groupRecordsByCalendarWeeks,
  groupRecordsByMonth,
  seedInitialDailyRecords,
  ensureDailySalesRange,
  DAILY_SALES_START_DATE,
  getWedTueWeekPeriodForDate,
  getSunSatWeekPeriodForDate,
  isWeekendIsoDate,
  hasDailySalesActivity
} from '../utils/dailySalesCalculations';
import {
  loadTechTimeCardsFromLocal,
  saveTechTimeCardsToLocal,
  normalizeTimeCardEntry,
  computeDailyTimeCardAggregates
} from '../utils/timeCardCalculations';
import { formatCurrency } from '../utils/formatters';
import {
  syncDailySalesToCloud,
  subscribeToDailySales,
  subscribeToTechTimeCards
} from '../lib/firestoreSync';
import {
  DailySalesCategoryGraphs,
  CategoryGraphKey,
  GraphTimeframe
} from './DailySalesCategoryGraphs';
import { DailySalesYoYReport } from './DailySalesYoYReport';

const STORAGE_KEY_DAILY_SALES = 'dealership_daily_sales_records_v1';

interface NumericCellInputProps {
  value: number;
  onCommit: (nextValue: number) => void;
  onFocusTrack: () => void;
  onBlurTrack: () => void;
  step?: string;
  integer?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Smooth numeric table cell input that preserves decimal typing and empty states while focused,
 * preventing cursor/value jumping during debounced Firestore sync.
 */
const NumericCellInput: React.FC<NumericCellInputProps> = ({
  value,
  onCommit,
  onFocusTrack,
  onBlurTrack,
  step = '0.01',
  integer = false,
  className = '',
  ariaLabel
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => String(value ?? 0));

  useEffect(() => {
    if (!isFocused) {
      setDraft(String(value ?? 0));
    }
  }, [value, isFocused]);

  return (
    <input
      type="number"
      min="0"
      step={step}
      aria-label={ariaLabel}
      value={isFocused ? draft : String(value ?? 0)}
      onFocus={(e) => {
        setIsFocused(true);
        setDraft(value === 0 ? '' : String(value));
        onFocusTrack();
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = integer ? parseInt(raw, 10) : parseFloat(raw);
        onCommit(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
      }}
      onBlur={() => {
        const parsed = integer ? parseInt(draft, 10) : parseFloat(draft);
        const finalVal = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
        setIsFocused(false);
        setDraft(String(finalVal));
        onCommit(finalVal);
        onBlurTrack();
      }}
      className={className}
    />
  );
};

interface DailySalesTrackerBoardProps {
  onBackToDashboard?: () => void;
}

export const DailySalesTrackerBoard: React.FC<DailySalesTrackerBoardProps> = ({
  onBackToDashboard
}) => {

  // Load records from persistent storage and ensure dates start Sept 1, 2025 to present
  const [records, setRecords] = useState<DailySalesRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DAILY_SALES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return ensureDailySalesRange(parsed);
        }
      }
    } catch {
      // ignore
    }
    return seedInitialDailyRecords();
  });

  // Active view tab: 'DAILY' | 'WEEKLY_WED_TUE' | 'MONTHLY' | 'RO_COUNT' | 'GRAPHS' | 'YOY_REPORT'
  const [activeTab, setActiveTab] = useState<'DAILY' | 'WEEKLY_WED_TUE' | 'MONTHLY' | 'RO_COUNT' | 'GRAPHS' | 'YOY_REPORT'>('DAILY');
  const [roViewGrouping, setRoViewGrouping] = useState<'DAY' | 'WEEK' | 'MONTH' | 'YTD'>('DAY');
  const [roTrackerPeriodView, setRoTrackerPeriodView] = useState<'ALL' | 'DAY' | 'WEEK' | 'MONTH' | 'YTD'>('ALL');
  const [roWeekCycle, setRoWeekCycle] = useState<'WED_TUE' | 'SUN_SAT'>('WED_TUE');
  const [summaryPeriodFilter, setSummaryPeriodFilter] = useState<string>('YTD');

  const todayIso = useMemo(() => {
    const d = new Date();
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const dy = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  }, []);

  const currentYear = todayIso.slice(0, 4);
  const [selectedRODate, setSelectedRODate] = useState<string>(todayIso);

  // Trend Graph Modal & Tab Shared State (Date Range + Per-Category Graphs)
  const [showGraphModal, setShowGraphModal] = useState(false);
  const [graphStartDate, setGraphStartDate] = useState<string>(DAILY_SALES_START_DATE);
  const [graphEndDate, setGraphEndDate] = useState<string>(todayIso);
  const [graphTimeframe, setGraphTimeframe] = useState<GraphTimeframe>('DAILY');
  const [focusedGraphCategory, setFocusedGraphCategory] = useState<CategoryGraphKey | null>(null);

  // Month filter for Daily Entry sheet
  const [selectedMonthFilter, setSelectedMonthFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [saveToast, setSaveToast] = useState<string | null>(null);

  // New Date Entry Modal state
  const [isAddDateModalOpen, setIsAddDateModalOpen] = useState(false);
  const [newDateInput, setNewDateInput] = useState(() => {
    const d = new Date();
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const dy = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  });

  const focusedInputsRef = useRef<number>(0);
  const pendingCloudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPendingCloudWriteRef = useRef<boolean>(false);
  const inFlightCloudSyncRef = useRef<number>(0);
  const lastLocalEditAtRef = useRef<number>(0);
  const latestRecordsRef = useRef<DailySalesRecord[]>(records);

  useEffect(() => {
    latestRecordsRef.current = records;
  }, [records]);

  const flushCloudSync = useCallback(() => {
    if (pendingCloudTimerRef.current) {
      clearTimeout(pendingCloudTimerRef.current);
      pendingCloudTimerRef.current = null;
    }
    if (!hasPendingCloudWriteRef.current) return;
    hasPendingCloudWriteRef.current = false;

    inFlightCloudSyncRef.current += 1;
    lastLocalEditAtRef.current = Date.now();
    Promise.resolve(syncDailySalesToCloud(latestRecordsRef.current)).finally(() => {
      inFlightCloudSyncRef.current = Math.max(0, inFlightCloudSyncRef.current - 1);
      lastLocalEditAtRef.current = Date.now();
    });
  }, []);

  useEffect(() => {
    return () => {
      flushCloudSync();
    };
  }, [flushCloudSync]);

  // Save records helper (debounced by default during typing; immediate for buttons)
  const saveRecords = useCallback(
    (updated: DailySalesRecord[], options?: { immediate?: boolean }) => {
      const sorted = [...updated].sort((a, b) => b.date.localeCompare(a.date));
      latestRecordsRef.current = sorted;
      setRecords(sorted);
      try {
        localStorage.setItem(STORAGE_KEY_DAILY_SALES, JSON.stringify(sorted));
      } catch {
        // ignore
      }

      hasPendingCloudWriteRef.current = true;
      lastLocalEditAtRef.current = Date.now();

      if (pendingCloudTimerRef.current) {
        clearTimeout(pendingCloudTimerRef.current);
        pendingCloudTimerRef.current = null;
      }

      if (options?.immediate) {
        flushCloudSync();
      } else {
        pendingCloudTimerRef.current = setTimeout(() => {
          flushCloudSync();
        }, 500);
      }
    },
    [flushCloudSync]
  );

  // Subscribe to real-time Firestore updates without clobbering active typing or pending writes
  useEffect(() => {
    const unsubscribe = subscribeToDailySales((cloudRecords) => {
      if (cloudRecords && Array.isArray(cloudRecords) && cloudRecords.length > 0) {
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
        const normalizedCloud = ensureDailySalesRange(cloudRecords);
        latestRecordsRef.current = normalizedCloud;
        setRecords(normalizedCloud);
        try {
          localStorage.setItem(STORAGE_KEY_DAILY_SALES, JSON.stringify(normalizedCloud));
        } catch {
          // ignore
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Saved Tech Time Cards (for pulling daily shop Actual Hours)
  const [timeCards, setTimeCards] = useState<TechTimeCardEntry[]>(() => loadTechTimeCardsFromLocal());

  useEffect(() => {
    const unsubscribe = subscribeToTechTimeCards((cloudCards) => {
      if (cloudCards && Array.isArray(cloudCards)) {
        const normalized = cloudCards
          .map(c => normalizeTimeCardEntry(c))
          .filter((c): c is TechTimeCardEntry => c !== null);
        setTimeCards(normalized);
        saveTechTimeCardsToLocal(normalized);
      }
    });
    return () => unsubscribe();
  }, []);

  const timeCardAggregates = useMemo(
    () => computeDailyTimeCardAggregates(timeCards),
    [timeCards]
  );

  const pendingTimeCardDates = useMemo(() => {
    const recordMap = new Map<string, DailySalesRecord>();
    records.forEach(r => recordMap.set(r.date, r));
    return Object.keys(timeCardAggregates).filter(dateStr => {
      const agg = timeCardAggregates[dateStr];
      if (!agg || agg.totalHours <= 0) return false;
      const existing = recordMap.get(dateStr);
      const currentActual = existing ? Number(existing.actualHours) || 0 : 0;
      return Math.abs(currentActual - agg.totalHours) > 0.01;
    });
  }, [records, timeCardAggregates]);

  // Compute Wednesday–Tuesday Weekly Rollups
  const wedTueWeeksList = useMemo(() => {
    return groupRecordsByWedTueWeeks(records);
  }, [records]);

  // Compute Sunday–Saturday Calendar Weekly Rollups
  const calendarWeeksList = useMemo(() => {
    return groupRecordsByCalendarWeeks(records);
  }, [records]);

  // Compute Monthly Rollups
  const monthlyList = useMemo(() => {
    return groupRecordsByMonth(records);
  }, [records]);

  // Mon–Fri records for Daily Entry & Day lists, plus active records (excluding blank weekends) for totals/averages
  const weekdayRecords = useMemo(() => {
    return records.filter(r => !isWeekendIsoDate(r.date));
  }, [records]);

  const weekendRecordsWithActivity = useMemo(() => {
    return records.filter(r => isWeekendIsoDate(r.date) && hasDailySalesActivity(r));
  }, [records]);

  const activeScheduleRecords = useMemo(() => {
    return records.filter(r => !isWeekendIsoDate(r.date) || hasDailySalesActivity(r));
  }, [records]);

  // Overall Running Metrics
  const overallTotals = useMemo(() => {
    let totalROs = 0;
    let totalActualHours = 0;
    let totalTechHours = 0;
    let totalLabor = 0;
    let totalParts = 0;

    activeScheduleRecords.forEach(r => {
      const c = computeDailyTotals(r);
      totalROs += c.roCount;
      totalActualHours += c.actualHours;
      totalTechHours += c.techHours;
      totalLabor += c.laborSales;
      totalParts += c.partsSales;
    });

    const totalSales = totalLabor + totalParts;
    const avgSalesPerRO = totalROs > 0 ? totalSales / totalROs : 0;
    const closedDaysCount = activeScheduleRecords.filter(r => r.isClosedHoliday).length;
    const daysCount = Math.max(0, activeScheduleRecords.length - closedDaysCount);
    const avgROsPerDay = daysCount > 0 ? totalROs / daysCount : 0;
    const hoursPerRO = totalROs > 0 ? totalTechHours / totalROs : 0;
    const efficiencyPct = totalActualHours > 0 ? (totalTechHours / totalActualHours) * 100 : 0;
    const effectiveLaborRate = totalTechHours > 0 ? totalLabor / totalTechHours : 0;

    return {
      daysCount,
      closedDaysCount,
      totalROs,
      avgROsPerDay,
      totalActualHours,
      totalTechHours,
      efficiencyPct,
      hoursPerRO,
      effectiveLaborRate,
      totalLabor,
      totalParts,
      totalSales,
      avgSalesPerRO,
      laborPct: totalSales > 0 ? (totalLabor / totalSales) * 100 : 0,
      partsPct: totalSales > 0 ? (totalParts / totalSales) * 100 : 0,
    };
  }, [activeScheduleRecords]);

  // Filtered Summary Metrics for Top KPI Cards (YTD, All Time, or Specific Month)
  const summaryTotals = useMemo(() => {
    let scopedRecords: DailySalesRecord[] = activeScheduleRecords;
    let periodLabel = 'All Time (Sept 1, 2025+)';

    if (summaryPeriodFilter === 'YTD') {
      const ytdStart = `${currentYear}-01-01`;
      scopedRecords = activeScheduleRecords.filter(r => r.date >= ytdStart && r.date <= todayIso);
      periodLabel = `Year to Date (${currentYear})`;
    } else if (summaryPeriodFilter !== 'ALL') {
      scopedRecords = activeScheduleRecords.filter(r => r.date.startsWith(summaryPeriodFilter));
      const matchedMonth = monthlyList.find(m => m.monthKey === summaryPeriodFilter);
      periodLabel = matchedMonth ? matchedMonth.monthLabel : summaryPeriodFilter;
    }

    let totalROs = 0;
    let totalActualHours = 0;
    let totalTechHours = 0;
    let totalLabor = 0;
    let totalParts = 0;

    scopedRecords.forEach(r => {
      const c = computeDailyTotals(r);
      totalROs += c.roCount;
      totalActualHours += c.actualHours;
      totalTechHours += c.techHours;
      totalLabor += c.laborSales;
      totalParts += c.partsSales;
    });

    const totalSales = totalLabor + totalParts;
    const avgSalesPerRO = totalROs > 0 ? totalSales / totalROs : 0;
    const closedDaysCount = scopedRecords.filter(r => r.isClosedHoliday).length;
    const daysCount = Math.max(0, scopedRecords.length - closedDaysCount);
    const avgROsPerDay = daysCount > 0 ? totalROs / daysCount : 0;
    const hoursPerRO = totalROs > 0 ? totalTechHours / totalROs : 0;
    const efficiencyPct = totalActualHours > 0 ? (totalTechHours / totalActualHours) * 100 : 0;
    const effectiveLaborRate = totalTechHours > 0 ? totalLabor / totalTechHours : 0;

    return {
      periodLabel,
      daysCount,
      closedDaysCount,
      totalROs,
      avgROsPerDay,
      totalActualHours,
      totalTechHours,
      efficiencyPct,
      hoursPerRO,
      effectiveLaborRate,
      totalLabor,
      totalParts,
      totalSales,
      avgSalesPerRO,
      laborPct: totalSales > 0 ? (totalLabor / totalSales) * 100 : 0,
      partsPct: totalSales > 0 ? (totalParts / totalSales) * 100 : 0,
    };
  }, [activeScheduleRecords, summaryPeriodFilter, currentYear, todayIso, monthlyList]);

  // Day / Week / Month / Year-to-Date RO Count Summary derived from selectedRODate
  const roPeriodOverview = useMemo(() => {
    const dayRecord = activeScheduleRecords.find(r => r.date === selectedRODate);
    const dayComputed = dayRecord ? computeDailyTotals(dayRecord) : null;
    const dayROCount = dayComputed ? dayComputed.roCount : 0;

    const activeWeeks = roWeekCycle === 'WED_TUE' ? wedTueWeeksList : calendarWeeksList;
    const weekInfo =
      roWeekCycle === 'WED_TUE'
        ? getWedTueWeekPeriodForDate(selectedRODate)
        : getSunSatWeekPeriodForDate(selectedRODate);
    const weekIdx = activeWeeks.findIndex(w => w.weekId === weekInfo.weekId);
    const currentWeek = weekIdx >= 0 ? activeWeeks[weekIdx] : null;
    const prevWeek = weekIdx >= 0 && weekIdx + 1 < activeWeeks.length ? activeWeeks[weekIdx + 1] : null;

    const monthKey = selectedRODate.slice(0, 7);
    const monthParts = monthKey.split('-').map(Number);
    const monthLabelFallback = new Date(
      monthParts[0] || 2026,
      (monthParts[1] || 1) - 1,
      15
    ).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const monthIdx = monthlyList.findIndex(m => m.monthKey === monthKey);
    const currentMonth = monthIdx >= 0 ? monthlyList[monthIdx] : null;
    const prevMonth = monthIdx >= 0 && monthIdx + 1 < monthlyList.length ? monthlyList[monthIdx + 1] : null;

    // Year to Date (Jan 1 of focus year through selectedRODate)
    const ytdYear = selectedRODate.slice(0, 4);
    const ytdStartDate = `${ytdYear}-01-01`;
    const ytdRecords = activeScheduleRecords.filter(r => r.date >= ytdStartDate && r.date <= selectedRODate);
    let ytdROCount = 0;
    let ytdActualHours = 0;
    let ytdFlagHours = 0;
    let ytdTotalSales = 0;
    ytdRecords.forEach(r => {
      const c = computeDailyTotals(r);
      ytdROCount += c.roCount;
      ytdActualHours += c.actualHours;
      ytdFlagHours += c.techHours;
      ytdTotalSales += c.totalSales;
    });
    const ytdClosedDaysCount = ytdRecords.filter(r => r.isClosedHoliday).length;
    const ytdDaysCount = Math.max(0, ytdRecords.length - ytdClosedDaysCount);
    const ytdAvgDailyROs = ytdDaysCount > 0 ? ytdROCount / ytdDaysCount : 0;

    // Prior Year same YTD window comparison (if prior year data exists)
    const priorYearNum = Number(ytdYear) - 1;
    const priorYtdStart = `${priorYearNum}-01-01`;
    const priorYtdEnd = `${priorYearNum}${selectedRODate.slice(4)}`;
    const priorYtdRecords = activeScheduleRecords.filter(r => r.date >= priorYtdStart && r.date <= priorYtdEnd);
    const priorYtdROCount = priorYtdRecords.reduce((sum, r) => sum + Math.max(0, Number(r.roCount) || 0), 0);
    const ytdDeltaVsPriorYear = priorYtdRecords.length > 0 ? ytdROCount - priorYtdROCount : null;

    // Monthly breakdown inside the YTD window (chronological Jan -> focus month) for the YTD table
    const ytdMonthMap = new Map<
      string,
      {
        monthKey: string;
        monthLabel: string;
        daysCount: number;
        totalROCount: number;
        totalActualHours: number;
        totalTechHours: number;
        totalSales: number;
      }
    >();
    ytdRecords.forEach(r => {
      const mKey = r.date.slice(0, 7);
      const c = computeDailyTotals(r);
      const openDayIncrement = c.isClosedHoliday ? 0 : 1;
      const existing = ytdMonthMap.get(mKey);
      if (existing) {
        existing.daysCount += openDayIncrement;
        existing.totalROCount += c.roCount;
        existing.totalActualHours += c.actualHours;
        existing.totalTechHours += c.techHours;
        existing.totalSales += c.totalSales;
      } else {
        const [yrStr, moStr] = mKey.split('-');
        const label = new Date(Number(yrStr), Number(moStr) - 1, 15).toLocaleDateString('en-US', {
          month: 'long',
          year: 'numeric',
        });
        ytdMonthMap.set(mKey, {
          monthKey: mKey,
          monthLabel: label,
          daysCount: openDayIncrement,
          totalROCount: c.roCount,
          totalActualHours: c.actualHours,
          totalTechHours: c.techHours,
          totalSales: c.totalSales,
        });
      }
    });

    const ytdMonthlyBreakdown = Array.from(ytdMonthMap.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .reduce<
        Array<{
          monthKey: string;
          monthLabel: string;
          daysCount: number;
          totalROCount: number;
          avgDailyROCount: number;
          runningYtdROs: number;
          totalActualHours: number;
          totalTechHours: number;
          totalSales: number;
        }>
      >((acc, item) => {
        const prevRunning = acc.length > 0 ? acc[acc.length - 1].runningYtdROs : 0;
        acc.push({
          ...item,
          avgDailyROCount: item.daysCount > 0 ? item.totalROCount / item.daysCount : 0,
          runningYtdROs: prevRunning + item.totalROCount,
        });
        return acc;
      }, []);

    return {
      dayRecordExists: Boolean(dayRecord),
      dayROCount,
      dayTotalSales: dayComputed ? dayComputed.totalSales : 0,
      dayActualHours: dayComputed ? dayComputed.actualHours : 0,
      dayFlagHours: dayComputed ? dayComputed.techHours : 0,
      weekLabel: weekInfo.label.replace('Pay Period: ', ''),
      weekROCount: currentWeek ? currentWeek.totalROCount : 0,
      weekDaysCount: currentWeek ? currentWeek.daysCount : 0,
      weekAvgDailyROs: currentWeek ? currentWeek.avgDailyROCount : 0,
      weekTotalSales: currentWeek ? currentWeek.totalSales : 0,
      weekDeltaROs:
        currentWeek && prevWeek ? currentWeek.totalROCount - prevWeek.totalROCount : null,
      monthLabel: currentMonth ? currentMonth.monthLabel : monthLabelFallback,
      monthROCount: currentMonth ? currentMonth.totalROCount : 0,
      monthDaysCount: currentMonth ? currentMonth.daysCount : 0,
      monthAvgDailyROs: currentMonth ? currentMonth.avgDailyROCount : 0,
      monthTotalSales: currentMonth ? currentMonth.totalSales : 0,
      monthDeltaROs:
        currentMonth && prevMonth ? currentMonth.totalROCount - prevMonth.totalROCount : null,
      ytdYear,
      ytdStartDate,
      ytdROCount,
      ytdDaysCount,
      ytdAvgDailyROs,
      ytdActualHours,
      ytdFlagHours,
      ytdTotalSales,
      ytdDeltaVsPriorYear,
      ytdMonthlyBreakdown,
    };
  }, [activeScheduleRecords, selectedRODate, roWeekCycle, wedTueWeeksList, calendarWeeksList, monthlyList]);

  // Handle inline updates (or upsert if date doesn't exist yet) to a daily record
  const handleUpdateRecord = useCallback(
    (
      dateStr: string,
      updates: Partial<DailySalesRecord>,
      options?: { immediate?: boolean }
    ) => {
      const current = latestRecordsRef.current;
      const existing = current.find(r => r.date === dateStr);
      const now = new Date().toISOString();
      const baseRecord: DailySalesRecord = existing
        ? { ...existing, ...updates, updatedAt: now }
        : {
            date: dateStr,
            roCount: 0,
            actualHours: 0,
            techHours: 0,
            laborSales: 0,
            partsSales: 0,
            ...updates,
            updatedAt: now
          };

      if (isWeekendIsoDate(dateStr) && !hasDailySalesActivity(baseRecord)) {
        if (!existing) return;
        saveRecords(current.filter(r => r.date !== dateStr), options);
        return;
      }

      const updated = existing
        ? current.map(r => (r.date === dateStr ? baseRecord : r))
        : [baseRecord, ...current];
      saveRecords(updated, options);
    },
    [saveRecords]
  );

  // Stepper helper for quick RO Count adjustments
  const handleStepROCount = (dateStr: string, delta: number) => {
    const existing = latestRecordsRef.current.find(r => r.date === dateStr);
    const currentCount = existing ? Math.max(0, Number(existing.roCount) || 0) : 0;
    const nextCount = Math.max(0, currentCount + delta);
    handleUpdateRecord(dateStr, { roCount: nextCount }, { immediate: true });
  };

  // Handle adding a new date record
  const handleAddDateRecord = () => {
    if (!newDateInput) return;
    if (isWeekendIsoDate(newDateInput)) {
      triggerSaveToast('Weekends (Sat/Sun) are excluded from the Daily Sales & RO Entry Sheet (Mon–Fri only).');
      return;
    }
    if (records.some(r => r.date === newDateInput)) {
      setSelectedRODate(newDateInput);
      setSelectedMonthFilter('ALL');
      setSearchQuery(newDateInput);
      setIsAddDateModalOpen(false);
      triggerSaveToast(`Selected existing record for ${newDateInput}.`);
      return;
    }
    const newRec: DailySalesRecord = {
      date: newDateInput,
      roCount: 0,
      actualHours: 0,
      techHours: 0,
      laborSales: 0,
      partsSales: 0,
      updatedAt: new Date().toISOString()
    };
    saveRecords([newRec, ...records], { immediate: true });
    setSelectedRODate(newDateInput);
    setIsAddDateModalOpen(false);
    triggerSaveToast(`Added record for ${newDateInput}.`);
  };

  // Toast alert
  const triggerSaveToast = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 3000);
  };

  // Pull all saved Time Card hours into the Actual Hours column
  const handlePullAllTimeCards = () => {
    const datesWithCards = Object.keys(timeCardAggregates).filter(
      d => (timeCardAggregates[d]?.totalHours || 0) > 0
    );
    if (datesWithCards.length === 0) {
      triggerSaveToast('No saved tech time card hours found yet.');
      return;
    }

    const current = latestRecordsRef.current;
    const recordMap = new Map<string, DailySalesRecord>();
    current.forEach(r => recordMap.set(r.date, r));

    const now = new Date().toISOString();
    let updatedCount = 0;

    datesWithCards.forEach(dateStr => {
      const agg = timeCardAggregates[dateStr];
      if (!agg || agg.totalHours <= 0) return;
      const existing = recordMap.get(dateStr);
      if (existing) {
        const prev = Number(existing.actualHours) || 0;
        if (Math.abs(prev - agg.totalHours) > 0.01) {
          recordMap.set(dateStr, { ...existing, actualHours: agg.totalHours, updatedAt: now });
          updatedCount += 1;
        }
      } else {
        recordMap.set(dateStr, {
          date: dateStr,
          roCount: 0,
          actualHours: agg.totalHours,
          techHours: 0,
          laborSales: 0,
          partsSales: 0,
          updatedAt: now
        });
        updatedCount += 1;
      }
    });

    if (updatedCount === 0) {
      triggerSaveToast('All Actual Hours already match your saved Time Cards.');
      return;
    }

    saveRecords(Array.from(recordMap.values()), { immediate: true });
    triggerSaveToast(`Pulled Time Card hours into Actual Hours for ${updatedCount} day(s).`);
  };

  // Filtered daily records (Monday through Friday only)
  const filteredDailyRecords = useMemo(() => {
    let list = weekdayRecords;
    if (selectedMonthFilter !== 'ALL') {
      list = list.filter(r => r.date.startsWith(selectedMonthFilter));
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(r => r.date.includes(q) || (r.notes && r.notes.toLowerCase().includes(q)));
    }
    return list;
  }, [weekdayRecords, selectedMonthFilter, searchQuery]);

  // Export to CSV
  const handleExportCSV = () => {
    const headers = [
      'Date',
      'Wednesday-Tuesday Week',
      '# of Repair Orders',
      'Actual Hours',
      'Flag Hours',
      'Efficiency %',
      'Total Labor Sales ($)',
      'Total Parts Sales ($)',
      'Total Parts & Labor ($)',
      'Average $/RO ($)',
      'Labor %',
      'Parts %',
      'Closed / Holiday',
      'Notes'
    ];

    const lines: string[] = [];
    lines.push('"Daily Repair Order Count & Sales Tracker (Starts Sept 1, 2025)"');
    lines.push('"Payroll Cycle: Wednesday through Tuesday"');
    lines.push('');
    lines.push(headers.map(h => `"${h}"`).join(','));

    activeScheduleRecords.forEach(r => {
      const c = computeDailyTotals(r);
      const weekInfo = getWedTueWeekPeriodForDate(r.date);
      const row = [
        r.date,
        weekInfo.label,
        c.roCount,
        c.actualHours.toFixed(1),
        c.techHours.toFixed(1),
        c.actualHours > 0 ? `${c.efficiencyPct.toFixed(1)}%` : '--',
        `$${c.laborSales.toFixed(2)}`,
        `$${c.partsSales.toFixed(2)}`,
        `$${c.totalSales.toFixed(2)}`,
        `$${c.avgSalesPerRO.toFixed(2)}`,
        `${c.laborPct.toFixed(1)}%`,
        `${c.partsPct.toFixed(1)}%`,
        c.isClosedHoliday ? 'Yes' : 'No',
        r.notes || ''
      ];
      lines.push(row.map(v => `"${v}"`).join(','));
    });

    const csv = lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Daily_RO_Sales_Tracker_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-100 overflow-hidden text-slate-900">

      {/* Top Header */}
      <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">

          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow-xs shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                  Daily Repair Order &amp; Sales Tracker
                </h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/60 uppercase tracking-widest">
                  Starts Sept 1, 2025
                </span>
                {saveToast && (
                  <span className="text-xs text-emerald-300 font-bold bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-600/50 animate-in fade-in">
                    ✓ {saveToast}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Track daily # of Repair Orders, Actual &amp; Flag Hours, Total Labor Sales, Total Parts Sales, Total Parts &amp; Labor, and Wed–Tue payroll weeks.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* View Mode Tabs */}
            <div className="bg-slate-800 p-1 rounded-xl flex items-center flex-wrap gap-0.5 border border-slate-700">
              <button
                type="button"
                onClick={() => setActiveTab('DAILY')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'DAILY'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Daily Log</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('WEEKLY_WED_TUE')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'WEEKLY_WED_TUE'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Wed–Tue Weeks</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('MONTHLY')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'MONTHLY'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Monthly Summary</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('RO_COUNT')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'RO_COUNT'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Hash className="w-3.5 h-3.5" />
                <span>RO Count (Day/Wk/Mo)</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('GRAPHS')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'GRAPHS'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Graphs</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('YOY_REPORT')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'YOY_REPORT'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>YoY Report</span>
              </button>
            </div>

            {/* Line Graph Button */}
            <button
              type="button"
              onClick={() => setShowGraphModal(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white shadow-sm transition-all cursor-pointer flex items-center gap-1.5 border border-blue-400/40"
              title="Open Interactive Line Graph Charts"
            >
              <TrendingUp className="w-4 h-4 text-yellow-300" />
              <span>Trend Line Graphs</span>
            </button>

            {onBackToDashboard && (
              <button
                type="button"
                onClick={onBackToDashboard}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors cursor-pointer"
              >
                ← Back
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">

        {/* Metric Summary Cards with Month / YTD Dropdown */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-2.5 rounded-xl border border-slate-200 shadow-2xs">
            <div className="flex items-center gap-2 flex-wrap">
              <Calendar className="w-4 h-4 text-emerald-700" />
              <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                Sales, Hours &amp; RO Summary
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                {summaryTotals.periodLabel}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="summary-period-select" className="text-[11px] font-bold text-slate-600">
                Period:
              </label>
              <select
                id="summary-period-select"
                value={summaryPeriodFilter}
                onChange={(e) => setSummaryPeriodFilter(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden cursor-pointer"
              >
                <option value="YTD">Year to Date ({currentYear})</option>
                <option value="ALL">All Time (Sept 1, 2025+)</option>
                <optgroup label="By Month">
                  {monthlyList.map((m) => (
                    <option key={m.monthKey} value={m.monthKey}>
                      {m.monthLabel}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            {/* 1. Total Parts & Labor */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs col-span-2 sm:col-span-3 lg:col-span-2 bg-gradient-to-br from-emerald-50/50 to-white">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-emerald-800 uppercase tracking-wider">
                  Total Parts &amp; Labor Sales
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-mono">
                  {summaryTotals.totalROs} ROs
                </span>
              </div>
              <div className="text-2xl sm:text-3xl font-black text-emerald-700 font-mono mt-1">
                {formatCurrency(summaryTotals.totalSales)}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {summaryTotals.periodLabel} • {summaryTotals.daysCount} days ({formatCurrency(summaryTotals.avgSalesPerRO)} avg $/RO).
              </p>
            </div>

            {/* 2. # of Repair Orders */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs border-l-4 border-l-purple-600">
              <span className="text-xs font-black text-purple-900 uppercase tracking-wider block">
                # of Repair Orders
              </span>
              <div className="text-lg sm:text-xl font-black text-slate-900 font-mono mt-1">
                {summaryTotals.totalROs}
              </div>
              <span className="text-xs font-bold text-purple-600 mt-0.5 block">
                {summaryTotals.avgROsPerDay.toFixed(1)} ROs / day
              </span>
            </div>

            {/* 3. Actual Hours */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs border-l-4 border-l-slate-600">
              <span className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-600" />
                <span>Actual Hours</span>
              </span>
              <div className="text-lg sm:text-xl font-black text-slate-900 font-mono mt-1">
                {summaryTotals.totalActualHours.toFixed(1)} <span className="text-xs font-bold text-slate-500">hrs</span>
              </div>
              <span className="text-xs font-bold text-slate-600 mt-0.5 block">
                {summaryTotals.totalActualHours > 0 ? `${summaryTotals.efficiencyPct.toFixed(1)}% Shop Eff.` : 'Clocked time'}
              </span>
            </div>

            {/* 4. Flag Hours */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs border-l-4 border-l-indigo-600">
              <span className="text-xs font-black text-indigo-900 uppercase tracking-wider flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-indigo-600" />
                <span>Flag Hours</span>
              </span>
              <div className="text-lg sm:text-xl font-black text-slate-900 font-mono mt-1">
                {summaryTotals.totalTechHours.toFixed(1)} <span className="text-xs font-bold text-slate-500">hrs</span>
              </div>
              <span className="text-xs font-bold text-indigo-600 mt-0.5 block">
                {summaryTotals.hoursPerRO.toFixed(2)} hrs / RO
              </span>
            </div>

            {/* 5. Total Labor Sales */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs border-l-4 border-l-blue-600">
              <span className="text-xs font-black text-blue-900 uppercase tracking-wider block">
                Total Labor Sales
              </span>
              <div className="text-lg sm:text-xl font-black text-slate-900 font-mono mt-1">
                {formatCurrency(summaryTotals.totalLabor)}
              </div>
              <span className="text-xs font-bold text-blue-600 mt-0.5 block">
                {summaryTotals.laborPct.toFixed(1)}% ({formatCurrency(summaryTotals.effectiveLaborRate)}/hr)
              </span>
            </div>

            {/* 6. Total Parts Sales */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs border-l-4 border-l-amber-600">
              <span className="text-xs font-black text-amber-900 uppercase tracking-wider block">
                Total Parts Sales
              </span>
              <div className="text-lg sm:text-xl font-black text-slate-900 font-mono mt-1">
                {formatCurrency(summaryTotals.totalParts)}
              </div>
              <span className="text-xs font-bold text-amber-600 mt-0.5 block">
                {summaryTotals.partsPct.toFixed(1)}% of P&amp;L total
              </span>
            </div>
          </div>
        </div>

        {/* RO Count by Day, Week, Month & Year to Date Strip */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-purple-100 text-purple-700">
                <Hash className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-xs sm:text-sm font-black text-slate-900 uppercase tracking-wider">
                  RO Count Tracker — Day, Week, Month &amp; YTD
                </h2>
                <p className="text-[11px] text-slate-500">
                  Track daily ticket volume alongside weekly, monthly, and year-to-date totals ({overallTotals.totalROs} all-time ROs • {overallTotals.avgROsPerDay.toFixed(1)} avg/day).
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <label htmlFor="ro-tracker-period-select" className="text-[11px] font-bold text-slate-600">
                View:
              </label>
              <select
                id="ro-tracker-period-select"
                value={roTrackerPeriodView}
                onChange={(e) =>
                  setRoTrackerPeriodView(e.target.value as 'ALL' | 'DAY' | 'WEEK' | 'MONTH' | 'YTD')
                }
                className="px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg font-bold text-xs text-slate-900 focus:ring-2 focus:ring-purple-500 focus:outline-hidden cursor-pointer"
              >
                <option value="ALL">All (Day, Week, Month &amp; YTD)</option>
                <option value="DAY">Day</option>
                <option value="WEEK">Week</option>
                <option value="MONTH">Month</option>
                <option value="YTD">Year to Date (YTD)</option>
              </select>

              <label className="text-[11px] font-bold text-slate-600">Focus Date:</label>
              <input
                type="date"
                min={DAILY_SALES_START_DATE}
                value={selectedRODate}
                onChange={(e) => e.target.value && setSelectedRODate(e.target.value)}
                className="px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-xs text-slate-900 focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
              />
              {selectedRODate !== todayIso && (
                <button
                  type="button"
                  onClick={() => setSelectedRODate(todayIso)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  Today
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (roTrackerPeriodView !== 'ALL') {
                    setRoViewGrouping(roTrackerPeriodView);
                  }
                  setActiveTab('RO_COUNT');
                }}
                className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
              >
                Open Full RO Count View
              </button>
            </div>
          </div>

          <div
            className={
              roTrackerPeriodView === 'ALL'
                ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3'
                : 'grid grid-cols-1 gap-3'
            }
          >
            {/* Day RO Count Card */}
            {(roTrackerPeriodView === 'ALL' || roTrackerPeriodView === 'DAY') && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                    Day RO Count ({selectedRODate})
                  </span>
                  {roTrackerPeriodView === 'DAY' && (
                    <span className="text-[11px] font-mono font-bold text-slate-600">
                      {formatCurrency(roPeriodOverview.dayTotalSales)} P&amp;L
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-black font-mono text-slate-900">
                      {roPeriodOverview.dayROCount}
                    </span>
                    <span className="text-xs font-bold text-slate-500">ROs</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleStepROCount(selectedRODate, -1)}
                      className="p-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 cursor-pointer"
                      title="Subtract 1 RO"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <NumericCellInput
                      integer
                      step="1"
                      value={roPeriodOverview.dayROCount}
                      ariaLabel="Selected day RO count"
                      onFocusTrack={() => {
                        focusedInputsRef.current += 1;
                      }}
                      onCommit={(val) => handleUpdateRecord(selectedRODate, { roCount: val })}
                      onBlurTrack={() => {
                        focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                        flushCloudSync();
                      }}
                      className="w-16 px-2 py-1 bg-white border border-slate-300 rounded-lg text-center font-mono font-black text-xs text-slate-900 focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={() => handleStepROCount(selectedRODate, 1)}
                      className="p-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white cursor-pointer"
                      title="Add 1 RO"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 flex items-center justify-between">
                  <span>
                    {roPeriodOverview.dayRecordExists
                      ? `Shop Avg: ${overallTotals.avgROsPerDay.toFixed(1)} ROs/day`
                      : 'No entry yet for this date — adjust above to start'}
                  </span>
                </div>
              </div>
            )}

            {/* Week RO Count Card */}
            {(roTrackerPeriodView === 'ALL' || roTrackerPeriodView === 'WEEK') && (
              <div className="p-3.5 rounded-xl bg-purple-50/50 border border-purple-200 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-purple-900">
                    Week RO Count
                  </span>
                  <div className="inline-flex rounded-md bg-white border border-purple-200 p-0.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setRoWeekCycle('WED_TUE')}
                      className={`px-1.5 py-0.5 rounded cursor-pointer ${
                        roWeekCycle === 'WED_TUE' ? 'bg-purple-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      Wed–Tue
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoWeekCycle('SUN_SAT')}
                      className={`px-1.5 py-0.5 rounded cursor-pointer ${
                        roWeekCycle === 'SUN_SAT' ? 'bg-purple-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      Sun–Sat
                    </button>
                  </div>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-black font-mono text-purple-900">
                      {roPeriodOverview.weekROCount}
                    </span>
                    <span className="text-xs font-bold text-purple-700">ROs</span>
                  </div>
                  {roPeriodOverview.weekDeltaROs !== null && (
                    <span
                      className={`text-[11px] font-black px-2 py-0.5 rounded font-mono ${
                        roPeriodOverview.weekDeltaROs >= 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {roPeriodOverview.weekDeltaROs >= 0 ? '+' : ''}
                      {roPeriodOverview.weekDeltaROs} vs prev wk
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-purple-800/80 flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">{roPeriodOverview.weekLabel}</span>
                  <span className="font-mono shrink-0">
                    {roPeriodOverview.weekDaysCount}d • {roPeriodOverview.weekAvgDailyROs.toFixed(1)}/day
                  </span>
                </div>
              </div>
            )}

            {/* Month RO Count Card */}
            {(roTrackerPeriodView === 'ALL' || roTrackerPeriodView === 'MONTH') && (
              <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-emerald-900">
                    Month RO Count
                  </span>
                  <span className="text-[11px] font-bold text-emerald-800 truncate">
                    {roPeriodOverview.monthLabel}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-black font-mono text-emerald-900">
                      {roPeriodOverview.monthROCount}
                    </span>
                    <span className="text-xs font-bold text-emerald-700">ROs</span>
                  </div>
                  {roPeriodOverview.monthDeltaROs !== null && (
                    <span
                      className={`text-[11px] font-black px-2 py-0.5 rounded font-mono ${
                        roPeriodOverview.monthDeltaROs >= 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {roPeriodOverview.monthDeltaROs >= 0 ? '+' : ''}
                      {roPeriodOverview.monthDeltaROs} vs prev mo
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-emerald-800/80 flex items-center justify-between gap-2">
                  <span>{roPeriodOverview.monthDaysCount} days logged</span>
                  <span className="font-mono font-bold">
                    {roPeriodOverview.monthAvgDailyROs.toFixed(1)} ROs/day
                  </span>
                </div>
              </div>
            )}

            {/* Year to Date RO Count Card */}
            {(roTrackerPeriodView === 'ALL' || roTrackerPeriodView === 'YTD') && (
              <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-blue-900">
                    Year to Date RO Count
                  </span>
                  <span className="text-[11px] font-bold text-blue-800 font-mono">
                    {roPeriodOverview.ytdYear} YTD
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-black font-mono text-blue-900">
                      {roPeriodOverview.ytdROCount}
                    </span>
                    <span className="text-xs font-bold text-blue-700">ROs</span>
                  </div>
                  {roPeriodOverview.ytdDeltaVsPriorYear !== null && (
                    <span
                      className={`text-[11px] font-black px-2 py-0.5 rounded font-mono ${
                        roPeriodOverview.ytdDeltaVsPriorYear >= 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {roPeriodOverview.ytdDeltaVsPriorYear >= 0 ? '+' : ''}
                      {roPeriodOverview.ytdDeltaVsPriorYear} vs prior YTD
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-blue-800/80 flex items-center justify-between gap-2">
                  <span>
                    Jan 1 – {selectedRODate} ({roPeriodOverview.ytdDaysCount}d)
                  </span>
                  <span className="font-mono font-bold shrink-0">
                    {roPeriodOverview.ytdAvgDailyROs.toFixed(1)}/day
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Action Controls Bar */}
        {activeTab !== 'GRAPHS' && activeTab !== 'YOY_REPORT' && (
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">

            <div className="flex items-center gap-2 flex-wrap">
              {activeTab === 'DAILY' && (
                <>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search date or notes..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                    />
                  </div>

                  <select
                    value={selectedMonthFilter}
                    onChange={(e) => setSelectedMonthFilter(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-extrabold text-slate-900 cursor-pointer focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                  >
                    <option value="ALL">All Months (From Sept 1, 2025)</option>
                    {monthlyList.map(m => (
                      <option key={m.monthKey} value={m.monthKey}>
                        {m.monthLabel}
                      </option>
                    ))}
                  </select>
                </>
              )}

              <button
                type="button"
                onClick={() => setIsAddDateModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add / Select Date</span>
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {(activeTab === 'DAILY' || activeTab === 'RO_COUNT') && (
                <button
                  type="button"
                  onClick={handlePullAllTimeCards}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer ${
                    pendingTimeCardDates.length > 0
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200'
                  }`}
                  title="Pull daily combined technician hours from Saved Tech Time Cards into Actual Hours"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {pendingTimeCardDates.length > 0
                      ? `Pull Time Cards (${pendingTimeCardDates.length})`
                      : 'Pull Time Cards'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV Report</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: DAILY ENTRY SHEET */}
        {activeTab === 'DAILY' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                Daily Sales &amp; RO Entry Sheet ({filteredDailyRecords.length} Weekdays • Mon–Fri)
              </span>
              <span className="text-[11px] text-slate-500">
                Enter # of ROs, Actual Hrs, Flag Hrs, Total Labor &amp; Total Parts • Auto-calculates Efficiency % &amp; Total Parts &amp; Labor
              </span>
            </div>

            {weekendRecordsWithActivity.length > 0 && (
              <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>Weekend data notice:</strong> Numbers exist on{' '}
                    {weekendRecordsWithActivity.map(w => `${w.date} (${w.roCount} ROs, ${formatCurrency(w.laborSales + w.partsSales)})`).join(', ')}. Weekends are hidden from this Mon–Fri sheet, though those totals remain in period summaries.
                  </span>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-[11px] uppercase font-black text-slate-600 border-b border-slate-200">
                    <th className="px-2.5 py-2.5">Date</th>
                    <th className="px-2.5 py-2.5">Wed–Tue Pay Period</th>
                    <th className="px-2 py-2.5 text-center"># of ROs</th>
                    <th className="px-1.5 py-2 text-center leading-tight w-16">
                      Actual<br />Hrs
                    </th>
                    <th className="px-2 py-2.5 text-center">Flag Hrs</th>
                    <th className="px-2 py-2.5 text-center">Eff %</th>
                    <th className="px-2 py-2.5">Total Labor Sales ($)</th>
                    <th className="px-2 py-2.5">Total Parts Sales ($)</th>
                    <th className="px-2.5 py-2.5 text-right bg-emerald-100/60 text-emerald-900">Total Parts &amp; Labor ($)</th>
                    <th className="px-2.5 py-2.5 text-right">Avg $/RO ($)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredDailyRecords.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-500 font-medium">
                        No daily records found for this filter. Click &ldquo;Add / Select Date&rdquo; above.
                      </td>
                    </tr>
                  ) : (
                    filteredDailyRecords.map(record => {
                      const computed = computeDailyTotals(record);
                      const weekInfo = getWedTueWeekPeriodForDate(record.date);
                      const dateParts = record.date.split('-').map(Number);
                      const dayName = new Date(
                        dateParts[0] || 2025,
                        (dateParts[1] || 1) - 1,
                        dateParts[2] || 1
                      ).toLocaleDateString('en-US', { weekday: 'short' });

                      return (
                        <tr
                          key={record.date}
                          className={`transition-colors ${
                            computed.isClosedHoliday
                              ? 'bg-amber-50/70 hover:bg-amber-50'
                              : 'hover:bg-emerald-50/30'
                          }`}
                        >
                          <td className="px-2.5 py-2 font-mono font-black text-slate-900 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span>
                                <span className="text-slate-400 font-sans font-bold mr-1.5">{dayName}</span>
                                {record.date}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextClosed = !record.isClosedHoliday;
                                  handleUpdateRecord(
                                    record.date,
                                    { isClosedHoliday: nextClosed },
                                    { immediate: true }
                                  );
                                  triggerSaveToast(
                                    nextClosed
                                      ? `${record.date} marked Closed / Holiday (excluded from daily averages).`
                                      : `${record.date} reopened as a normal shop day.`
                                  );
                                }}
                                title={
                                  computed.isClosedHoliday
                                    ? 'Click to mark as an open shop day'
                                    : 'Mark as Closed / Holiday so it is excluded from Avg ROs/Day & daily averages'
                                }
                                className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-bold border transition-colors cursor-pointer ${
                                  computed.isClosedHoliday
                                    ? 'bg-amber-200/80 text-amber-950 border-amber-400 hover:bg-amber-300'
                                    : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300'
                                }`}
                              >
                                {computed.isClosedHoliday ? 'Holiday / Closed' : 'Holiday?'}
                              </button>
                            </div>
                          </td>
                          <td className="px-2.5 py-2 font-medium text-slate-600 text-[11px] whitespace-nowrap">
                            {weekInfo.label.replace('Pay Period: ', '')}
                          </td>

                          {/* # of Repair Orders */}
                          <td className="px-2 py-2 text-center">
                            <NumericCellInput
                              integer
                              step="1"
                              value={computed.roCount}
                              ariaLabel={`RO count for ${record.date}`}
                              onFocusTrack={() => {
                                focusedInputsRef.current += 1;
                              }}
                              onCommit={(val) => handleUpdateRecord(record.date, { roCount: val })}
                              onBlurTrack={() => {
                                focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                flushCloudSync();
                              }}
                              className="w-16 px-2 py-1 bg-white border border-slate-300 rounded text-center font-mono font-black text-xs text-purple-900 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                            />
                          </td>

                          {/* Actual Hours */}
                          <td
                            className="px-1.5 py-2 text-center whitespace-nowrap"
                            title={
                              timeCardAggregates[record.date]?.techBreakdown?.length
                                ? `Saved Time Cards (${timeCardAggregates[record.date].totalHours.toFixed(2)}h):\n` +
                                  timeCardAggregates[record.date].techBreakdown
                                    .map(t => `${t.techName}: ${t.hours.toFixed(2)}h`)
                                    .join('\n')
                                : undefined
                            }
                          >
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <NumericCellInput
                                step="any"
                                value={computed.actualHours}
                                ariaLabel={`Actual hours for ${record.date}`}
                                onFocusTrack={() => {
                                  focusedInputsRef.current += 1;
                                }}
                                onCommit={(val) => handleUpdateRecord(record.date, { actualHours: val })}
                                onBlurTrack={() => {
                                  focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                  flushCloudSync();
                                }}
                                className="w-14 px-1.5 py-1 bg-white border border-slate-300 rounded text-center font-mono font-extrabold text-xs text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                              />
                              {(() => {
                                const agg = timeCardAggregates[record.date];
                                if (!agg || agg.totalHours <= 0) return null;
                                const differs = Math.abs(computed.actualHours - agg.totalHours) > 0.01;
                                return differs ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleUpdateRecord(
                                        record.date,
                                        { actualHours: agg.totalHours },
                                        { immediate: true }
                                      );
                                      triggerSaveToast(`Updated ${record.date} Actual Hours to ${agg.totalHours.toFixed(2)}h from Time Cards.`);
                                    }}
                                    className="text-[9px] font-mono font-bold px-1 py-0.2 rounded bg-blue-100 hover:bg-blue-200 text-blue-800 border border-blue-300 cursor-pointer whitespace-nowrap"
                                    title="Click to pull saved Time Card total into Actual Hours"
                                  >
                                    TC: {agg.totalHours.toFixed(1)}h
                                  </button>
                                ) : (
                                  <span className="text-[9px] font-mono font-semibold text-emerald-700 whitespace-nowrap">
                                    ✓ TC
                                  </span>
                                );
                              })()}
                            </div>
                          </td>

                          {/* Flag Hours */}
                          <td className="px-2 py-2 text-center">
                            <NumericCellInput
                              step="any"
                              value={computed.techHours}
                              ariaLabel={`Flag hours for ${record.date}`}
                              onFocusTrack={() => {
                                focusedInputsRef.current += 1;
                              }}
                              onCommit={(val) => handleUpdateRecord(record.date, { techHours: val })}
                              onBlurTrack={() => {
                                focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                flushCloudSync();
                              }}
                              className="w-20 px-2 py-1 bg-white border border-slate-300 rounded text-center font-mono font-extrabold text-xs text-indigo-900 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                            />
                          </td>

                          {/* Efficiency % (Flag / Actual) */}
                          <td className="px-2 py-2 text-center font-mono font-bold whitespace-nowrap">
                            {computed.isClosedHoliday && computed.actualHours === 0 ? (
                              <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-sans font-black bg-amber-100 text-amber-900 border border-amber-300">
                                CLOSED
                              </span>
                            ) : computed.actualHours > 0 ? (
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-black ${
                                  computed.efficiencyPct >= 100
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : computed.efficiencyPct >= 85
                                    ? 'bg-blue-50 text-blue-700'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {computed.efficiencyPct.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-slate-300">--</span>
                            )}
                          </td>

                          {/* Total Labor Sales */}
                          <td className="px-2 py-2">
                            <div className="relative w-28">
                              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
                              <NumericCellInput
                                step="0.01"
                                value={computed.laborSales}
                                ariaLabel={`Total labor sales for ${record.date}`}
                                onFocusTrack={() => {
                                  focusedInputsRef.current += 1;
                                }}
                                onCommit={(val) => handleUpdateRecord(record.date, { laborSales: val })}
                                onBlurTrack={() => {
                                  focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                  flushCloudSync();
                                }}
                                className="w-full pl-5 pr-2 py-1 bg-white border border-slate-300 rounded font-mono font-extrabold text-xs text-blue-900 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                              />
                            </div>
                          </td>

                          {/* Total Parts Sales */}
                          <td className="px-2 py-2">
                            <div className="relative w-28">
                              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
                              <NumericCellInput
                                step="0.01"
                                value={computed.partsSales}
                                ariaLabel={`Total parts sales for ${record.date}`}
                                onFocusTrack={() => {
                                  focusedInputsRef.current += 1;
                                }}
                                onCommit={(val) => handleUpdateRecord(record.date, { partsSales: val })}
                                onBlurTrack={() => {
                                  focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                  flushCloudSync();
                                }}
                                className="w-full pl-5 pr-2 py-1 bg-white border border-slate-300 rounded font-mono font-extrabold text-xs text-amber-900 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                              />
                            </div>
                          </td>

                          {/* Total Parts & Labor */}
                          <td className="px-2.5 py-2 text-right font-mono font-black text-emerald-800 whitespace-nowrap bg-emerald-50/60">
                            {formatCurrency(computed.totalSales)}
                          </td>

                          {/* Avg $/RO */}
                          <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                            {formatCurrency(computed.avgSalesPerRO)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: WEDNESDAY - TUESDAY WEEKLY ROLLUP */}
        {activeTab === 'WEEKLY_WED_TUE' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                Wednesday – Tuesday Payroll Week Sales Summaries ({wedTueWeeksList.length} Weeks)
              </span>
              <span className="text-[11px] text-emerald-700 font-bold">
                Aligned with Dealership Payroll Cycle
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-[11px] uppercase font-black text-slate-600 border-b border-slate-200">
                    <th className="px-3 py-3">Pay Period</th>
                    <th className="px-3 py-3 text-center">Days</th>
                    <th className="px-3 py-3 text-center"># of ROs</th>
                    <th className="px-3 py-3 text-center">Actual Hrs</th>
                    <th className="px-3 py-3 text-center">Flag Hrs</th>
                    <th className="px-3 py-3 text-center">Eff %</th>
                    <th className="px-3 py-3 text-right">Labor Sales ($)</th>
                    <th className="px-3 py-3 text-right">Parts Sales ($)</th>
                    <th className="px-3 py-3 text-right bg-emerald-100/60 text-emerald-900">Total Parts &amp; Labor ($)</th>
                    <th className="px-3 py-3 text-right">Avg $/RO ($)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {wedTueWeeksList.map(week => (
                    <tr key={week.weekId} className="hover:bg-emerald-50/30 transition-colors">
                      <td className="px-3 py-3 font-bold text-slate-900 whitespace-nowrap">
                        {week.weekLabel}
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-bold text-slate-700">
                        {week.daysCount}d
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-black text-purple-900 text-sm">
                        {week.totalROCount}
                        <span className="block text-[10px] text-slate-500 font-normal">
                          {week.avgDailyROCount.toFixed(1)}/day
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-bold text-slate-800 text-sm">
                        {week.totalActualHours.toFixed(1)}
                        <span className="block text-[10px] text-slate-500 font-normal">
                          {week.avgDailyActualHours.toFixed(1)}/day
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-black text-indigo-900 text-sm">
                        {week.totalTechHours.toFixed(1)}
                        <span className="block text-[10px] text-slate-500 font-normal">
                          {week.hoursPerRO.toFixed(2)} hrs/RO
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-bold">
                        {week.totalActualHours > 0 ? (
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-black ${
                              week.efficiencyPct >= 100
                                ? 'bg-emerald-100 text-emerald-800'
                                : week.efficiencyPct >= 85
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {week.efficiencyPct.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-slate-300">--</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-blue-900">
                        {formatCurrency(week.totalLaborSales)}
                        <span className="block text-[10px] text-blue-600 font-normal">{week.laborPct.toFixed(1)}%</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-amber-900">
                        {formatCurrency(week.totalPartsSales)}
                        <span className="block text-[10px] text-amber-600 font-normal">{week.partsPct.toFixed(1)}%</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-black text-emerald-800 text-sm bg-emerald-50/70">
                        {formatCurrency(week.totalSales)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(week.avgSalesPerRO)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: MONTHLY SUMMARY */}
        {activeTab === 'MONTHLY' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                Monthly Sales &amp; RO Summaries ({monthlyList.length} Months)
              </span>
              <span className="text-[11px] text-slate-500 font-medium">
                Monthly cumulative RO count, actual &amp; flag hours, efficiency, labor, parts &amp; combined total
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-[11px] uppercase font-black text-slate-600 border-b border-slate-200">
                    <th className="px-3 py-3">Month</th>
                    <th className="px-3 py-3 text-center">Days</th>
                    <th className="px-3 py-3 text-center"># of ROs</th>
                    <th className="px-3 py-3 text-center">Actual Hrs</th>
                    <th className="px-3 py-3 text-center">Flag Hrs</th>
                    <th className="px-3 py-3 text-center">Eff %</th>
                    <th className="px-3 py-3 text-right">Labor Sales ($)</th>
                    <th className="px-3 py-3 text-right">Parts Sales ($)</th>
                    <th className="px-3 py-3 text-right bg-emerald-100/60 text-emerald-900">Total Parts &amp; Labor ($)</th>
                    <th className="px-3 py-3 text-right">Avg $/RO ($)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {monthlyList.map(month => (
                    <tr key={month.monthKey} className="hover:bg-emerald-50/30 transition-colors">
                      <td className="px-3 py-3 font-black text-slate-900 text-sm whitespace-nowrap">
                        {month.monthLabel}
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-bold text-slate-700">
                        {month.daysCount}d
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-black text-purple-900 text-sm">
                        {month.totalROCount}
                        <span className="block text-[10px] text-slate-500 font-normal">
                          {month.avgDailyROCount.toFixed(1)}/day
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-bold text-slate-800 text-sm">
                        {month.totalActualHours.toFixed(1)}
                        <span className="block text-[10px] text-slate-500 font-normal">
                          {month.avgDailyActualHours.toFixed(1)}/day
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-black text-indigo-900 text-sm">
                        {month.totalTechHours.toFixed(1)}
                        <span className="block text-[10px] text-slate-500 font-normal">
                          {month.hoursPerRO.toFixed(2)} hrs/RO
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-mono font-bold">
                        {month.totalActualHours > 0 ? (
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-black ${
                              month.efficiencyPct >= 100
                                ? 'bg-emerald-100 text-emerald-800'
                                : month.efficiencyPct >= 85
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {month.efficiencyPct.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-slate-300">--</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-blue-900">
                        {formatCurrency(month.totalLaborSales)}
                        <span className="block text-[10px] text-blue-600 font-normal">{month.laborPct.toFixed(1)}%</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-amber-900">
                        {formatCurrency(month.totalPartsSales)}
                        <span className="block text-[10px] text-amber-600 font-normal">{month.partsPct.toFixed(1)}%</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-black text-emerald-800 text-sm bg-emerald-50/70">
                        {formatCurrency(month.totalSales)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(month.avgSalesPerRO)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: DEDICATED RO COUNT TRACKER (BY DAY, WEEK, MONTH & YTD) */}
        {activeTab === 'RO_COUNT' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                  RO Count Breakdown
                </span>
                <select
                  aria-label="RO Count Breakdown grouping"
                  value={roViewGrouping}
                  onChange={(e) =>
                    setRoViewGrouping(e.target.value as 'DAY' | 'WEEK' | 'MONTH' | 'YTD')
                  }
                  className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-purple-900 focus:ring-2 focus:ring-purple-500 focus:outline-hidden cursor-pointer"
                >
                  <option value="DAY">Day ({weekdayRecords.length} weekdays)</option>
                  <option value="WEEK">
                    Week ({(roWeekCycle === 'WED_TUE' ? wedTueWeeksList : calendarWeeksList).length} weeks)
                  </option>
                  <option value="MONTH">Month ({monthlyList.length} months)</option>
                  <option value="YTD">Year to Date ({roPeriodOverview.ytdYear})</option>
                </select>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {roViewGrouping === 'WEEK' && (
                  <div className="inline-flex rounded-lg bg-slate-100 border border-slate-300 p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setRoWeekCycle('WED_TUE')}
                      className={`px-2.5 py-1 rounded-md cursor-pointer ${
                        roWeekCycle === 'WED_TUE' ? 'bg-purple-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      Wed–Tue Payroll Week
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoWeekCycle('SUN_SAT')}
                      className={`px-2.5 py-1 rounded-md cursor-pointer ${
                        roWeekCycle === 'SUN_SAT' ? 'bg-purple-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      Sun–Sat Calendar Week
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setFocusedGraphCategory('RO_COUNT');
                    setGraphTimeframe(
                      roViewGrouping === 'DAY'
                        ? 'DAILY'
                        : roViewGrouping === 'WEEK'
                        ? 'WEEKLY_WED_TUE'
                        : 'MONTHLY'
                    );
                    setShowGraphModal(true);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white cursor-pointer flex items-center gap-1.5"
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>View RO Count Graph</span>
                </button>
              </div>
            </div>

            {roViewGrouping === 'DAY' && (() => {
              const maxDayRO = Math.max(...weekdayRecords.map(r => Math.max(0, Number(r.roCount) || 0)), 1);
              return (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-[11px] uppercase font-black text-slate-600 border-b border-slate-200">
                        <th className="px-3 py-3">Date</th>
                        <th className="px-3 py-3">Week</th>
                        <th className="px-3 py-3 text-center">RO Count</th>
                        <th className="px-3 py-3 w-44">Daily Volume</th>
                        <th className="px-3 py-3 text-center">Actual / Flag Hrs</th>
                        <th className="px-3 py-3 text-right">Total Parts &amp; Labor</th>
                        <th className="px-3 py-3 text-right">Avg $/RO</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {weekdayRecords.map(record => {
                        const computed = computeDailyTotals(record);
                        const weekInfo =
                          roWeekCycle === 'WED_TUE'
                            ? getWedTueWeekPeriodForDate(record.date)
                            : getSunSatWeekPeriodForDate(record.date);
                        const barPct = Math.min(100, Math.round((computed.roCount / maxDayRO) * 100));
                        const dateParts = record.date.split('-').map(Number);
                        const dayName = new Date(
                          dateParts[0] || 2025,
                          (dateParts[1] || 1) - 1,
                          dateParts[2] || 1
                        ).toLocaleDateString('en-US', { weekday: 'short' });

                        return (
                          <tr key={record.date} className="hover:bg-purple-50/30 transition-colors">
                            <td className="px-3 py-2.5 font-mono font-black text-slate-900 whitespace-nowrap">
                              <span className="text-slate-500 font-sans mr-1.5">{dayName}</span>
                              {record.date}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600 font-medium text-[11px] whitespace-nowrap">
                              {weekInfo.label.replace('Pay Period: ', '')}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleStepROCount(record.date, -1)}
                                  className="p-1 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 cursor-pointer"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <NumericCellInput
                                  integer
                                  step="1"
                                  value={computed.roCount}
                                  ariaLabel={`RO count for ${record.date}`}
                                  onFocusTrack={() => {
                                    focusedInputsRef.current += 1;
                                  }}
                                  onCommit={(val) => handleUpdateRecord(record.date, { roCount: val })}
                                  onBlurTrack={() => {
                                    focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
                                    flushCloudSync();
                                  }}
                                  className="w-14 px-1.5 py-1 bg-white border border-slate-300 rounded text-center font-mono font-black text-xs text-purple-900 focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleStepROCount(record.date, 1)}
                                  className="p-1 rounded bg-purple-100 hover:bg-purple-200 border border-purple-300 text-purple-800 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                                <div
                                  className="bg-purple-600 h-2.5 rounded-full transition-all"
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            </td>
                            <td
                              className="px-3 py-2.5 text-center font-mono font-bold text-indigo-800 whitespace-nowrap"
                              title={
                                timeCardAggregates[record.date]?.techBreakdown?.length
                                  ? `Saved Time Cards (${timeCardAggregates[record.date].totalHours.toFixed(2)}h):\n` +
                                    timeCardAggregates[record.date].techBreakdown
                                      .map(t => `${t.techName}: ${t.hours.toFixed(2)}h`)
                                      .join('\n')
                                  : undefined
                              }
                            >
                              <div className="inline-flex items-center gap-1.5">
                                <span>
                                  <span className="text-slate-600">{computed.actualHours.toFixed(1)}</span>
                                  <span className="text-slate-400 mx-1">/</span>
                                  <span>{computed.techHours.toFixed(1)}h</span>
                                </span>
                                {(() => {
                                  const agg = timeCardAggregates[record.date];
                                  if (!agg || agg.totalHours <= 0) return null;
                                  const differs = Math.abs(computed.actualHours - agg.totalHours) > 0.01;
                                  return differs ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleUpdateRecord(
                                          record.date,
                                          { actualHours: agg.totalHours },
                                          { immediate: true }
                                        );
                                        triggerSaveToast(`Updated ${record.date} Actual Hours to ${agg.totalHours.toFixed(2)}h from Time Cards.`);
                                      }}
                                      className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-100 hover:bg-blue-200 text-blue-800 border border-blue-300 cursor-pointer"
                                      title="Pull saved Time Card hours into Actual Hours"
                                    >
                                      TC {agg.totalHours.toFixed(1)}h
                                    </button>
                                  ) : null;
                                })()}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                              {formatCurrency(computed.totalSales)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">
                              {formatCurrency(computed.avgSalesPerRO)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {roViewGrouping === 'WEEK' && (() => {
              const activeWeeks = roWeekCycle === 'WED_TUE' ? wedTueWeeksList : calendarWeeksList;
              const maxWeekRO = Math.max(...activeWeeks.map(w => w.totalROCount), 1);
              return (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-[11px] uppercase font-black text-slate-600 border-b border-slate-200">
                        <th className="px-3 py-3">
                          {roWeekCycle === 'WED_TUE' ? 'Wed–Tue Payroll Week' : 'Sun–Sat Calendar Week'}
                        </th>
                        <th className="px-3 py-3 text-center">Days</th>
                        <th className="px-3 py-3 text-center">Total RO Count</th>
                        <th className="px-3 py-3 text-center">Avg ROs / Day</th>
                        <th className="px-3 py-3 text-center">vs Prior Week</th>
                        <th className="px-3 py-3 w-44">Weekly Volume</th>
                        <th className="px-3 py-3 text-center">Actual / Flag Hrs</th>
                        <th className="px-3 py-3 text-right">Total Parts &amp; Labor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {activeWeeks.map((week, idx) => {
                        const prev = idx + 1 < activeWeeks.length ? activeWeeks[idx + 1] : null;
                        const delta = prev ? week.totalROCount - prev.totalROCount : null;
                        const barPct = Math.min(100, Math.round((week.totalROCount / maxWeekRO) * 100));
                        return (
                          <tr key={week.weekId} className="hover:bg-purple-50/30 transition-colors">
                            <td className="px-3 py-3 font-bold text-slate-900 whitespace-nowrap">
                              {week.weekLabel.replace('Pay Period: ', '')}
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold text-slate-700">
                              {week.daysCount}d
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-black text-purple-900 text-sm">
                              {week.totalROCount} ROs
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold text-slate-800">
                              {week.avgDailyROCount.toFixed(1)}
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold">
                              {delta === null ? (
                                <span className="text-slate-400">—</span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-black ${
                                    delta >= 0
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-red-100 text-red-800'
                                  }`}
                                >
                                  {delta >= 0 ? '+' : ''}
                                  {delta}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                                <div
                                  className="bg-purple-600 h-2.5 rounded-full transition-all"
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold text-indigo-800 whitespace-nowrap">
                              <span className="text-slate-600">{week.totalActualHours.toFixed(1)}</span>
                              <span className="text-slate-400 mx-1">/</span>
                              <span>{week.totalTechHours.toFixed(1)}h</span>
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">
                              {formatCurrency(week.totalSales)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {roViewGrouping === 'MONTH' && (() => {
              const maxMonthRO = Math.max(...monthlyList.map(m => m.totalROCount), 1);
              return (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-[11px] uppercase font-black text-slate-600 border-b border-slate-200">
                        <th className="px-3 py-3">Month</th>
                        <th className="px-3 py-3 text-center">Days</th>
                        <th className="px-3 py-3 text-center">Total RO Count</th>
                        <th className="px-3 py-3 text-center">Avg ROs / Day</th>
                        <th className="px-3 py-3 text-center">vs Prior Month</th>
                        <th className="px-3 py-3 w-44">Monthly Volume</th>
                        <th className="px-3 py-3 text-center">Actual / Flag Hrs</th>
                        <th className="px-3 py-3 text-right">Total Parts &amp; Labor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {monthlyList.map((month, idx) => {
                        const prev = idx + 1 < monthlyList.length ? monthlyList[idx + 1] : null;
                        const delta = prev ? month.totalROCount - prev.totalROCount : null;
                        const barPct = Math.min(100, Math.round((month.totalROCount / maxMonthRO) * 100));
                        return (
                          <tr key={month.monthKey} className="hover:bg-emerald-50/30 transition-colors">
                            <td className="px-3 py-3 font-black text-slate-900 text-sm whitespace-nowrap">
                              {month.monthLabel}
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold text-slate-700">
                              {month.daysCount}d
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-black text-purple-900 text-sm">
                              {month.totalROCount} ROs
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold text-slate-800">
                              {month.avgDailyROCount.toFixed(1)}
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold">
                              {delta === null ? (
                                <span className="text-slate-400">—</span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-black ${
                                    delta >= 0
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-red-100 text-red-800'
                                  }`}
                                >
                                  {delta >= 0 ? '+' : ''}
                                  {delta}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                                <div
                                  className="bg-emerald-600 h-2.5 rounded-full transition-all"
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold text-indigo-800 whitespace-nowrap">
                              <span className="text-slate-600">{month.totalActualHours.toFixed(1)}</span>
                              <span className="text-slate-400 mx-1">/</span>
                              <span>{month.totalTechHours.toFixed(1)}h</span>
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">
                              {formatCurrency(month.totalSales)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {roViewGrouping === 'YTD' && (() => {
              const ytdRows = roPeriodOverview.ytdMonthlyBreakdown;
              const maxYtdMonthRO = Math.max(...ytdRows.map(m => m.totalROCount), 1);
              return (
                <div className="space-y-0">
                  <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-black text-blue-900 uppercase tracking-wider">
                        {roPeriodOverview.ytdYear} Year-to-Date RO Progression
                      </span>
                      <p className="text-[11px] text-blue-800/80">
                        Jan 1, {roPeriodOverview.ytdYear} through {selectedRODate} ({roPeriodOverview.ytdDaysCount} days logged)
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-mono">
                      <div>
                        <span className="text-blue-700 font-sans font-bold mr-1">YTD ROs:</span>
                        <span className="font-black text-blue-950 text-sm">{roPeriodOverview.ytdROCount}</span>
                      </div>
                      <div>
                        <span className="text-blue-700 font-sans font-bold mr-1">Avg/Day:</span>
                        <span className="font-black text-blue-950">{roPeriodOverview.ytdAvgDailyROs.toFixed(1)}</span>
                      </div>
                      <div>
                        <span className="text-blue-700 font-sans font-bold mr-1">YTD P&amp;L:</span>
                        <span className="font-black text-emerald-700">{formatCurrency(roPeriodOverview.ytdTotalSales)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-100 text-[11px] uppercase font-black text-slate-600 border-b border-slate-200">
                          <th className="px-3 py-3">Month</th>
                          <th className="px-3 py-3 text-center">Days</th>
                          <th className="px-3 py-3 text-center">Month ROs</th>
                          <th className="px-3 py-3 text-center">Running YTD ROs</th>
                          <th className="px-3 py-3 text-center">Avg ROs / Day</th>
                          <th className="px-3 py-3 w-44">Monthly Volume</th>
                          <th className="px-3 py-3 text-center">Actual / Flag Hrs</th>
                          <th className="px-3 py-3 text-right">Total Parts &amp; Labor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {ytdRows.map((month) => {
                          const barPct = Math.min(100, Math.round((month.totalROCount / maxYtdMonthRO) * 100));
                          return (
                            <tr key={month.monthKey} className="hover:bg-blue-50/30 transition-colors">
                              <td className="px-3 py-3 font-black text-slate-900 text-sm whitespace-nowrap">
                                {month.monthLabel}
                              </td>
                              <td className="px-3 py-3 text-center font-mono font-bold text-slate-700">
                                {month.daysCount}d
                              </td>
                              <td className="px-3 py-3 text-center font-mono font-black text-purple-900 text-sm">
                                {month.totalROCount} ROs
                              </td>
                              <td className="px-3 py-3 text-center font-mono font-black text-blue-900 text-sm">
                                {month.runningYtdROs} ROs
                              </td>
                              <td className="px-3 py-3 text-center font-mono font-bold text-slate-800">
                                {month.avgDailyROCount.toFixed(1)}
                              </td>
                              <td className="px-3 py-3">
                                <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                                  <div
                                    className="bg-blue-600 h-2.5 rounded-full transition-all"
                                    style={{ width: `${barPct}%` }}
                                  />
                                </div>
                              </td>
                              <td className="px-3 py-3 text-center font-mono font-bold text-indigo-800 whitespace-nowrap">
                                <span className="text-slate-600">{month.totalActualHours.toFixed(1)}</span>
                                <span className="text-slate-400 mx-1">/</span>
                                <span>{month.totalTechHours.toFixed(1)}h</span>
                              </td>
                              <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">
                                {formatCurrency(month.totalSales)}
                              </td>
                            </tr>
                          );
                        })}
                        {ytdRows.length === 0 && (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-slate-500 font-semibold">
                              No records logged in {roPeriodOverview.ytdYear} through {selectedRODate}.
                            </td>
                          </tr>
                        )}
                      </tbody>
                      {ytdRows.length > 0 && (
                        <tfoot>
                          <tr className="bg-blue-50 border-t-2 border-blue-200 text-xs font-black text-slate-900">
                            <td className="px-3 py-3 uppercase tracking-wider text-blue-950">
                              {roPeriodOverview.ytdYear} YTD Total
                            </td>
                            <td className="px-3 py-3 text-center font-mono">
                              {roPeriodOverview.ytdDaysCount}d
                            </td>
                            <td className="px-3 py-3 text-center font-mono text-purple-900 text-sm">
                              {roPeriodOverview.ytdROCount} ROs
                            </td>
                            <td className="px-3 py-3 text-center font-mono text-blue-950 text-sm">
                              {roPeriodOverview.ytdROCount} ROs
                            </td>
                            <td className="px-3 py-3 text-center font-mono">
                              {roPeriodOverview.ytdAvgDailyROs.toFixed(1)}
                            </td>
                            <td className="px-3 py-3 text-[11px] text-blue-800 font-semibold">
                              Cumulative YTD
                            </td>
                            <td className="px-3 py-3 text-center font-mono text-indigo-900 whitespace-nowrap">
                              <span className="text-slate-700">{roPeriodOverview.ytdActualHours.toFixed(1)}</span>
                              <span className="text-slate-400 mx-1">/</span>
                              <span>{roPeriodOverview.ytdFlagHours.toFixed(1)}h</span>
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-emerald-700 text-sm">
                              {formatCurrency(roPeriodOverview.ytdTotalSales)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* TAB 5: PER-CATEGORY LINE GRAPHS WITH DATE RANGE */}
        {activeTab === 'GRAPHS' && (
          <DailySalesCategoryGraphs
            records={records}
            startDate={graphStartDate}
            endDate={graphEndDate}
            onChangeStartDate={setGraphStartDate}
            onChangeEndDate={setGraphEndDate}
            timeframe={graphTimeframe}
            onChangeTimeframe={setGraphTimeframe}
            focusedCategory={focusedGraphCategory}
            onChangeFocusedCategory={setFocusedGraphCategory}
            todayIso={todayIso}
            variant="embedded"
          />
        )}

        {/* TAB 6: YEAR-OVER-YEAR (YoY) COMPARISON REPORT */}
        {activeTab === 'YOY_REPORT' && (
          <DailySalesYoYReport
            records={records}
            todayIso={todayIso}
          />
        )}

      </div>

      {/* ========================================================================= */}
      {/* INTERACTIVE LINE GRAPH MODAL                                               */}
      {/* ========================================================================= */}
      {showGraphModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-slate-900 text-white rounded-2xl border-2 border-slate-700 shadow-2xl w-full max-w-6xl flex flex-col max-h-[92vh] overflow-hidden">

            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-blue-600 text-white shadow-xs">
                  <TrendingUp className="w-5 h-5 text-yellow-300" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white tracking-tight">
                    Category Trend Line Graphs
                  </h3>
                  <p className="text-xs text-slate-400">
                    Individual line graphs for # of ROs, Actual Hours, Flag Hours, Efficiency %, Labor Sales, Parts Sales, Total Parts &amp; Labor, and Avg $/RO with custom date range filtering.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGraphModal(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Per-Category Line Graphs & Date Range Controls */}
            <div className="flex-1 p-4 sm:p-6 overflow-y-auto">
              <DailySalesCategoryGraphs
                records={records}
                startDate={graphStartDate}
                endDate={graphEndDate}
                onChangeStartDate={setGraphStartDate}
                onChangeEndDate={setGraphEndDate}
                timeframe={graphTimeframe}
                onChangeTimeframe={setGraphTimeframe}
                focusedCategory={focusedGraphCategory}
                onChangeFocusedCategory={setFocusedGraphCategory}
                todayIso={todayIso}
                variant="modal"
              />
            </div>

            {/* Footer */}
            <div className="px-6 py-3 bg-slate-950 border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGraphModal(false)}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer shadow-xs"
              >
                Close Chart Window
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ADD / SELECT DATE MODAL                                                    */}
      {/* ========================================================================= */}
      {isAddDateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4 text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900">
                Add / Edit Daily Record
              </h3>
              <button
                type="button"
                onClick={() => setIsAddDateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Date (Starts Sept 1, 2025):</label>
                <input
                  type="date"
                  min={DAILY_SALES_START_DATE}
                  value={newDateInput}
                  onChange={(e) => setNewDateInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                If date already exists, this will filter to it. If it doesn&apos;t, a new blank record will be created.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsAddDateModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddDateRecord}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs"
              >
                Add / Select Date
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
