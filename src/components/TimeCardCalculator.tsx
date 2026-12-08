import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Clock,
  RotateCcw,
  ArrowLeft,
  ShieldAlert,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Users,
  Plus,
  RefreshCw,
  CheckCircle2,
  Calculator
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TechTimeCardEntry, TimeCardDayPunch } from '../types/timeCards';
import {
  STORAGE_KEY_AUTO_SYNC_TIME_CARDS,
  STORAGE_KEY_CUSTOM_TIME_CARD_TECHS,
  normalizeMilitaryTime,
  calculateShiftMinutes,
  calculateDayPunchMinutes,
  formatMinutesToHoursMins,
  getTodayIsoLocal,
  shiftIsoDate,
  createBlankTimeCard,
  normalizeTimeCardEntry,
  loadTechTimeCardsFromLocal,
  saveTechTimeCardsToLocal,
  computeDailyTimeCardAggregates,
  buildTimeCardTechnicianRoster,
  makeTimeCardId,
  normalizeTechKey
} from '../utils/timeCardCalculations';
import { getWedTueWeekPeriodForDate, ensureDailySalesRange, normalizeDailySalesRecord } from '../utils/dailySalesCalculations';
import { DailySalesRecord } from '../types/dailySales';
import {
  syncTechTimeCardsToCloud,
  subscribeToTechTimeCards,
  syncDailySalesToCloud,
  subscribeToProfitabilityWeeks
} from '../lib/firestoreSync';

const STORAGE_KEY_DAILY_SALES = 'dealership_daily_sales_records_v1';
const STORAGE_KEY_SCRATCHPAD = 'dealership_time_card_scratchpad_v1';
const SCRATCHPAD_DAY_NAMES = ['Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday'];
const PUNCH_FIELDS: (keyof Pick<TimeCardDayPunch, 'in1' | 'out1' | 'in2' | 'out2'>)[] = ['in1', 'out1', 'in2', 'out2'];

type ScratchpadDayRow = {
  dayName: string;
  in1: string;
  out1: string;
  in2: string;
  out2: string;
};

const createBlankScratchpadDays = (): ScratchpadDayRow[] =>
  SCRATCHPAD_DAY_NAMES.map(dayName => ({
    dayName,
    in1: '',
    out1: '',
    in2: '',
    out2: '',
  }));

export type DayPunch = TimeCardDayPunch;
export { normalizeMilitaryTime };

interface TimeCardCalculatorProps {
  onBackToDashboard?: () => void;
}

function pushDatesToDailySalesActualHours(
  targetDates: string[],
  cards: TechTimeCardEntry[]
): { updatedCount: number; totalHoursSynced: number } {
  if (targetDates.length === 0) return { updatedCount: 0, totalHoursSynced: 0 };

  const aggregates = computeDailyTimeCardAggregates(cards);
  let records: DailySalesRecord[] = [];
  try {
    const saved = localStorage.getItem(STORAGE_KEY_DAILY_SALES);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        records = parsed
          .filter((r: any) => r && typeof r.date === 'string')
          .map((r: any) => normalizeDailySalesRecord(r));
      }
    }
  } catch {
    // ignore
  }
  if (records.length === 0) {
    records = ensureDailySalesRange([]);
  }

  const recordMap = new Map<string, DailySalesRecord>();
  records.forEach(r => recordMap.set(r.date, r));

  const now = new Date().toISOString();
  let updatedCount = 0;
  let totalHoursSynced = 0;

  targetDates.forEach(dateStr => {
    const agg = aggregates[dateStr];
    const nextActual = agg ? agg.totalHours : 0;
    const existing = recordMap.get(dateStr);

    if (existing) {
      const prevActual = Number(existing.actualHours) || 0;
      if (Math.abs(prevActual - nextActual) > 0.001) {
        recordMap.set(dateStr, {
          ...existing,
          actualHours: nextActual,
          updatedAt: now
        });
        updatedCount += 1;
      }
    } else if (nextActual > 0) {
      recordMap.set(dateStr, {
        date: dateStr,
        roCount: 0,
        actualHours: nextActual,
        techHours: 0,
        laborSales: 0,
        partsSales: 0,
        updatedAt: now
      });
      updatedCount += 1;
    }

    totalHoursSynced += nextActual;
  });

  if (updatedCount > 0) {
    const updatedList = Array.from(recordMap.values()).sort((a, b) => b.date.localeCompare(a.date));
    try {
      localStorage.setItem(STORAGE_KEY_DAILY_SALES, JSON.stringify(updatedList));
    } catch {
      // ignore
    }
    void syncDailySalesToCloud(updatedList);
  }

  return { updatedCount, totalHoursSynced: Number(totalHoursSynced.toFixed(2)) };
}

export const TimeCardCalculator: React.FC<TimeCardCalculatorProps> = ({ onBackToDashboard }) => {
  const { currentUser, users } = useApp();
  const isManager = currentUser.role === 'SERVICE_MANAGER';

  const [calculatorMode, setCalculatorMode] = useState<'TECH' | 'SCRATCHPAD'>('TECH');
  const [scratchpadLabel, setScratchpadLabel] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SCRATCHPAD);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.label === 'string') return parsed.label;
      }
    } catch {}
    return '';
  });
  const [scratchpadDays, setScratchpadDays] = useState<ScratchpadDayRow[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SCRATCHPAD);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed?.days) && parsed.days.length === 7) {
          return parsed.days.map((d: any, idx: number) => ({
            dayName: SCRATCHPAD_DAY_NAMES[idx],
            in1: typeof d?.in1 === 'string' ? d.in1 : '',
            out1: typeof d?.out1 === 'string' ? d.out1 : '',
            in2: typeof d?.in2 === 'string' ? d.in2 : '',
            out2: typeof d?.out2 === 'string' ? d.out2 : '',
          }));
        }
      }
    } catch {}
    return createBlankScratchpadDays();
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY_SCRATCHPAD,
        JSON.stringify({ label: scratchpadLabel, days: scratchpadDays })
      );
    } catch {}
  }, [scratchpadLabel, scratchpadDays]);

  const todayIso = useMemo(() => getTodayIsoLocal(), []);
  const currentPeriod = useMemo(() => getWedTueWeekPeriodForDate(todayIso), [todayIso]);

  // Persistent saved cards across all techs & weeks
  const [cards, setCards] = useState<TechTimeCardEntry[]>(() => loadTechTimeCardsFromLocal());

  // Custom added technician names (for techs not in Staff Management / Ledger)
  const [customTechNames, setCustomTechNames] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_TIME_CARD_TECHS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Auto-sync toggle: automatically updates Daily & RO Tracker's Actual Hours for dates with logged punches
  const [autoSyncActualHours, setAutoSyncActualHours] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AUTO_SYNC_TIME_CARDS);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  // Selected Wed–Tue week start date
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>(currentPeriod.startDate);
  const selectedPeriod = useMemo(
    () => getWedTueWeekPeriodForDate(selectedWeekStart),
    [selectedWeekStart]
  );

  // Live Profitability Ledger roster (keeps authoritative full names across devices)
  const [ledgerTechNames, setLedgerTechNames] = useState<string[] | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = subscribeToProfitabilityWeeks((cloudWeeks) => {
      if (cloudWeeks && Array.isArray(cloudWeeks) && cloudWeeks[0]?.rows) {
        const names = cloudWeeks[0].rows
          .map(r => (r?.name || '').trim())
          .filter(Boolean);
        if (names.length > 0) {
          setLedgerTechNames(names);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Technician roster
  const techRoster = useMemo(
    () => buildTimeCardTechnicianRoster(users, cards, customTechNames, ledgerTechNames),
    [users, cards, customTechNames, ledgerTechNames]
  );

  const [selectedTechName, setSelectedTechName] = useState<string>(() => techRoster[0] || 'Technician 1');

  useEffect(() => {
    if (techRoster.length > 0 && !techRoster.some(n => normalizeTechKey(n) === normalizeTechKey(selectedTechName))) {
      setSelectedTechName(techRoster[0]);
    }
  }, [techRoster, selectedTechName]);

  // Add new custom tech inline
  const [isAddingTech, setIsAddingTech] = useState(false);
  const [newTechNameInput, setNewTechNameInput] = useState('');
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const triggerToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(null), 3200);
  }, []);

  // Cloud sync refs (never overwrite active typing)
  const focusedInputsRef = useRef<number>(0);
  const pendingCloudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPendingCloudWriteRef = useRef<boolean>(false);
  const inFlightCloudSyncRef = useRef<number>(0);
  const lastLocalEditAtRef = useRef<number>(0);
  const latestCardsRef = useRef<TechTimeCardEntry[]>(cards);

  useEffect(() => {
    latestCardsRef.current = cards;
  }, [cards]);

  const flushCloudSync = useCallback(() => {
    if (pendingCloudTimerRef.current) {
      clearTimeout(pendingCloudTimerRef.current);
      pendingCloudTimerRef.current = null;
    }
    if (!hasPendingCloudWriteRef.current) return;
    hasPendingCloudWriteRef.current = false;

    inFlightCloudSyncRef.current += 1;
    lastLocalEditAtRef.current = Date.now();
    Promise.resolve(syncTechTimeCardsToCloud(latestCardsRef.current)).finally(() => {
      inFlightCloudSyncRef.current = Math.max(0, inFlightCloudSyncRef.current - 1);
      lastLocalEditAtRef.current = Date.now();
    });
  }, []);

  useEffect(() => {
    return () => {
      flushCloudSync();
    };
  }, [flushCloudSync]);

  // Real-time Firestore listener for Time Cards
  useEffect(() => {
    const unsubscribe = subscribeToTechTimeCards((cloudCards) => {
      if (cloudCards && Array.isArray(cloudCards)) {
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
        const normalized = cloudCards
          .map(c => normalizeTimeCardEntry(c))
          .filter((c): c is TechTimeCardEntry => c !== null);
        latestCardsRef.current = normalized;
        setCards(normalized);
        saveTechTimeCardsToLocal(normalized);
      }
    });
    return () => unsubscribe();
  }, []);

  const saveCards = useCallback(
    (
      updatedCards: TechTimeCardEntry[],
      options?: { immediate?: boolean; syncDates?: string[] }
    ) => {
      latestCardsRef.current = updatedCards;
      setCards(updatedCards);
      saveTechTimeCardsToLocal(updatedCards);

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

      if (autoSyncActualHours && options?.syncDates && options.syncDates.length > 0) {
        pushDatesToDailySalesActualHours(options.syncDates, updatedCards);
      }
    },
    [autoSyncActualHours, flushCloudSync]
  );

  // Active time card for selected tech + selected week
  const activeCard = useMemo(() => {
    const targetId = makeTimeCardId(selectedPeriod.startDate, selectedTechName);
    const existing = cards.find(c => c.id === targetId);
    return existing || createBlankTimeCard(selectedPeriod.startDate, selectedTechName);
  }, [cards, selectedPeriod.startDate, selectedTechName]);

  const days = activeCard.days;

  // Daily aggregates across ALL techs
  const dailyAggregates = useMemo(() => computeDailyTimeCardAggregates(cards), [cards]);

  // Weekly hours per tech for badge display in the tech selector
  const techWeeklyHoursMap = useMemo(() => {
    const map = new Map<string, number>();
    cards
      .filter(c => c.weekStartDate === selectedPeriod.startDate)
      .forEach(c => {
        const totalMin = c.days.reduce((sum, d) => sum + calculateDayPunchMinutes(d), 0);
        map.set(normalizeTechKey(c.techName), Number((totalMin / 60).toFixed(2)));
      });
    return map;
  }, [cards, selectedPeriod.startDate]);

  // Upsert punch change for current tech & week
  const updateActiveDays = useCallback(
    (
      updater: (prevDays: TimeCardDayPunch[]) => TimeCardDayPunch[],
      options?: { immediate?: boolean; syncDates?: string[] }
    ) => {
      const currentList = latestCardsRef.current;
      const targetId = makeTimeCardId(selectedPeriod.startDate, selectedTechName);
      const existing = currentList.find(c => c.id === targetId) || createBlankTimeCard(selectedPeriod.startDate, selectedTechName);
      const nextDays = updater(existing.days);

      const hasAnyPunch = nextDays.some(
        d => d.in1.trim() || d.out1.trim() || d.in2.trim() || d.out2.trim()
      );

      let updatedList: TechTimeCardEntry[];
      if (!hasAnyPunch) {
        updatedList = currentList.filter(c => c.id !== targetId);
      } else {
        const updatedCard: TechTimeCardEntry = {
          ...existing,
          id: targetId,
          weekStartDate: selectedPeriod.startDate,
          weekEndDate: selectedPeriod.endDate,
          weekLabel: selectedPeriod.label,
          techName: selectedTechName.trim(),
          days: nextDays,
          updatedAt: new Date().toISOString(),
        };
        const exists = currentList.some(c => c.id === targetId);
        updatedList = exists
          ? currentList.map(c => (c.id === targetId ? updatedCard : c))
          : [updatedCard, ...currentList];
      }

      saveCards(updatedList, options);
    },
    [saveCards, selectedPeriod, selectedTechName]
  );

  // Security guard: restricted only to Service Manager
  if (!isManager) {
    return (
      <div className="p-8 bg-white rounded-2xl border border-red-200 text-center max-w-lg mx-auto shadow-sm my-auto">
        <ShieldAlert className="w-12 h-12 text-red-600 mx-auto mb-3" />
        <h3 className="text-lg font-bold text-slate-900">Restricted Manager Tool</h3>
        <p className="text-sm text-slate-600 mt-1">
          The Time Card Calculator is strictly designated for the Service Manager. Your active account ({currentUser.name}) does not have permission.
        </p>
        {onBackToDashboard && (
          <button
            onClick={onBackToDashboard}
            className="mt-4 px-4 py-2 bg-blue-600 text-white text-xs font-bold rounded-lg hover:bg-blue-700 cursor-pointer"
          >
            Return to My Workspace
          </button>
        )}
      </div>
    );
  }

  // Update punch field as user types
  const handlePunchChange = (
    index: number,
    field: 'in1' | 'out1' | 'in2' | 'out2',
    value: string
  ) => {
    const targetDate = days[index]?.date;
    updateActiveDays(
      prev => {
        const next = [...prev];
        next[index] = { ...next[index], [field]: value };
        return next;
      },
      { immediate: false, syncDates: targetDate ? [targetDate] : undefined }
    );
  };

  // Normalize on blur (e.g. typing "0800" or "800" formats to "08:00")
  const handlePunchBlur = (
    index: number,
    field: 'in1' | 'out1' | 'in2' | 'out2',
    value: string
  ) => {
    focusedInputsRef.current = Math.max(0, focusedInputsRef.current - 1);
    const targetDate = days[index]?.date;
    if (!value.trim()) {
      if (autoSyncActualHours && targetDate) {
        pushDatesToDailySalesActualHours([targetDate], latestCardsRef.current);
      }
      flushCloudSync();
      return;
    }
    const normalized = normalizeMilitaryTime(value);
    updateActiveDays(
      prev => {
        const next = [...prev];
        next[index] = { ...next[index], [field]: normalized };
        return next;
      },
      { immediate: true, syncDates: targetDate ? [targetDate] : undefined }
    );
  };

  const handleClearDay = (index: number) => {
    const targetDate = days[index]?.date;
    updateActiveDays(
      prev => {
        const next = [...prev];
        next[index] = { ...next[index], in1: '', out1: '', in2: '', out2: '' };
        return next;
      },
      { immediate: true, syncDates: targetDate ? [targetDate] : undefined }
    );
    triggerToast(`Cleared ${days[index]?.dayName} for ${selectedTechName}.`);
  };

  const handleClearAll = () => {
    const weekDates = days.map(d => d.date);
    updateActiveDays(
      prev => prev.map(d => ({ ...d, in1: '', out1: '', in2: '', out2: '' })),
      { immediate: true, syncDates: weekDates }
    );
    triggerToast(`Cleared week punches for ${selectedTechName}.`);
    setTimeout(() => {
      const first = document.getElementById('punch-input-0') as HTMLInputElement | null;
      if (first) {
        first.focus();
        first.select();
      }
    }, 50);
  };

  const handleSyncWeekNow = () => {
    const weekDates = days.map(d => d.date);
    const datesWithHours = weekDates.filter(dt => (dailyAggregates[dt]?.totalHours || 0) > 0);
    const { updatedCount, totalHoursSynced } = pushDatesToDailySalesActualHours(weekDates, cards);
    if (datesWithHours.length === 0 && updatedCount === 0) {
      triggerToast('No logged time card hours in this week to sync yet.');
      return;
    }
    triggerToast(
      updatedCount > 0
        ? `Synced ${updatedCount} day(s) (${totalHoursSynced.toFixed(2)} hrs) to Daily & RO Tracker Actual Hours.`
        : `Daily & RO Tracker Actual Hours already match (${totalHoursSynced.toFixed(2)} hrs).`
    );
  };

  const handleToggleAutoSync = () => {
    const next = !autoSyncActualHours;
    setAutoSyncActualHours(next);
    try {
      localStorage.setItem(STORAGE_KEY_AUTO_SYNC_TIME_CARDS, String(next));
    } catch {
      // ignore
    }
    if (next) {
      const weekDates = days.map(d => d.date).filter(dt => (dailyAggregates[dt]?.totalHours || 0) > 0);
      if (weekDates.length > 0) {
        pushDatesToDailySalesActualHours(weekDates, cards);
      }
      triggerToast('Auto-sync ON: Punches automatically update RO Tracker Actual Hours.');
    } else {
      triggerToast('Auto-sync OFF: Use "Sync Week to Actual Hrs" when ready.');
    }
  };

  const handleAddCustomTech = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTechNameInput.trim();
    if (!clean) return;
    if (!customTechNames.some(n => normalizeTechKey(n) === normalizeTechKey(clean))) {
      const updated = [...customTechNames, clean];
      setCustomTechNames(updated);
      try {
        localStorage.setItem(STORAGE_KEY_CUSTOM_TIME_CARD_TECHS, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    setSelectedTechName(clean);
    setNewTechNameInput('');
    setIsAddingTech(false);
    triggerToast(`Selected ${clean}.`);
  };

  // Handle Enter key navigation (press Enter to move to next punch input, Shift+Enter to move back)
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    dayIdx: number,
    field: 'in1' | 'out1' | 'in2' | 'out2'
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();

      const currentValue = days[dayIdx][field];
      if (currentValue && currentValue.trim()) {
        const normalized = normalizeMilitaryTime(currentValue);
        const targetDate = days[dayIdx]?.date;
        updateActiveDays(
          prev => {
            const next = [...prev];
            next[dayIdx] = { ...next[dayIdx], [field]: normalized };
            return next;
          },
          { immediate: false, syncDates: targetDate ? [targetDate] : undefined }
        );
      }

      const fieldIdx = PUNCH_FIELDS.indexOf(field);
      const currentFlat = dayIdx * 4 + fieldIdx;
      const totalInputs = 7 * 4;

      const targetFlat = e.shiftKey
        ? (currentFlat - 1 + totalInputs) % totalInputs
        : (currentFlat + 1) % totalInputs;

      const nextInput = document.getElementById(`punch-input-${targetFlat}`) as HTMLInputElement | null;
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const fieldIdx = PUNCH_FIELDS.indexOf(field);
      const nextDayIdx = (dayIdx + 1) % 7;
      const targetFlat = nextDayIdx * 4 + fieldIdx;
      const nextInput = document.getElementById(`punch-input-${targetFlat}`) as HTMLInputElement | null;
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const fieldIdx = PUNCH_FIELDS.indexOf(field);
      const prevDayIdx = (dayIdx - 1 + 7) % 7;
      const targetFlat = prevDayIdx * 4 + fieldIdx;
      const nextInput = document.getElementById(`punch-input-${targetFlat}`) as HTMLInputElement | null;
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      }
    }
  };

  // Calculations per day for selected technician
  const dailyCalculations = days.map(day => {
    const shift1Min = calculateShiftMinutes(day.in1, day.out1);
    const shift2Min = calculateShiftMinutes(day.in2, day.out2);
    const totalMin = shift1Min + shift2Min;
    const decimalHours = totalMin / 60;

    return {
      shift1Min,
      shift2Min,
      totalMin,
      formattedHrmin: formatMinutesToHoursMins(totalMin),
      decimalHours: Number(decimalHours.toFixed(2))
    };
  });

  // Weekly Total for selected tech
  const totalWeeklyMinutes = dailyCalculations.reduce((sum, d) => sum + d.totalMin, 0);
  const totalWeeklyHours = Number((totalWeeklyMinutes / 60).toFixed(2));

  // Combined Shop Total for this Wed–Tue week across ALL technicians
  const shopWeekTotalMinutes = days.reduce(
    (sum, d) => sum + (dailyAggregates[d.date]?.totalMinutes || 0),
    0
  );
  const shopWeekTotalHours = Number((shopWeekTotalMinutes / 60).toFixed(2));

  // Scratchpad calculations & handlers (completely isolated from techs & shop metrics)
  const scratchpadCalculations = scratchpadDays.map(day => {
    const shift1Min = calculateShiftMinutes(day.in1, day.out1);
    const shift2Min = calculateShiftMinutes(day.in2, day.out2);
    const totalMin = shift1Min + shift2Min;
    return {
      totalMin,
      formattedHrmin: formatMinutesToHoursMins(totalMin),
      decimalHours: Number((totalMin / 60).toFixed(2)),
    };
  });
  const scratchpadTotalMinutes = scratchpadCalculations.reduce((sum, d) => sum + d.totalMin, 0);
  const scratchpadTotalHours = Number((scratchpadTotalMinutes / 60).toFixed(2));

  const handleScratchpadChange = (
    idx: number,
    field: 'in1' | 'out1' | 'in2' | 'out2',
    value: string
  ) => {
    setScratchpadDays(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: value };
      return next;
    });
  };

  const handleScratchpadBlur = (
    idx: number,
    field: 'in1' | 'out1' | 'in2' | 'out2',
    value: string
  ) => {
    if (!value.trim()) return;
    const normalized = normalizeMilitaryTime(value);
    setScratchpadDays(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: normalized };
      return next;
    });
  };

  const handleScratchpadKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    dayIdx: number,
    field: 'in1' | 'out1' | 'in2' | 'out2'
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const cur = scratchpadDays[dayIdx][field];
      if (cur && cur.trim()) {
        const normalized = normalizeMilitaryTime(cur);
        handleScratchpadChange(dayIdx, field, normalized);
      }
      const fieldIdx = PUNCH_FIELDS.indexOf(field);
      const totalInputs = 7 * 4;
      const currentFlat = dayIdx * 4 + fieldIdx;
      const targetFlat = e.shiftKey
        ? (currentFlat - 1 + totalInputs) % totalInputs
        : (currentFlat + 1) % totalInputs;
      const nextEl = document.getElementById(`scratchpad-input-${targetFlat}`) as HTMLInputElement | null;
      if (nextEl) {
        nextEl.focus();
        nextEl.select();
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const fieldIdx = PUNCH_FIELDS.indexOf(field);
      const nextDayIdx = e.key === 'ArrowDown' ? (dayIdx + 1) % 7 : (dayIdx - 1 + 7) % 7;
      const nextEl = document.getElementById(`scratchpad-input-${nextDayIdx * 4 + fieldIdx}`) as HTMLInputElement | null;
      if (nextEl) {
        nextEl.focus();
        nextEl.select();
      }
    }
  };

  const handleClearScratchpadDay = (idx: number) => {
    setScratchpadDays(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], in1: '', out1: '', in2: '', out2: '' };
      return next;
    });
  };

  const handleClearScratchpadAll = () => {
    setScratchpadLabel('');
    setScratchpadDays(createBlankScratchpadDays());
    triggerToast('Scratchpad cleared.');
    setTimeout(() => {
      const first = document.getElementById('scratchpad-input-0') as HTMLInputElement | null;
      if (first) {
        first.focus();
        first.select();
      }
    }, 50);
  };

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-10">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-3">
          {onBackToDashboard && (
            <button
              onClick={onBackToDashboard}
              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer"
              title="Return to Master Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="p-2 rounded-xl bg-slate-900 text-white shadow-2xs">
            <Clock className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-black text-slate-900 tracking-tight">
                Saved Tech Time Cards
              </h1>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>Auto-Saved to Cloud</span>
              </span>
              {statusToast && (
                <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded">
                  ✓ {statusToast}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <span className="text-xs text-slate-500 font-medium">
                Military Time (00:00 – 23:59) • Press Enter ↵ to advance
              </span>
            </div>
          </div>
        </div>

        {/* Mode Switcher + Sync Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setCalculatorMode('TECH')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                calculatorMode === 'TECH'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Saved Tech Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setCalculatorMode('SCRATCHPAD')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                calculatorMode === 'SCRATCHPAD'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Quick Scratchpad</span>
            </button>
          </div>

          {calculatorMode === 'TECH' && (
            <>
              <button
                type="button"
                onClick={handleToggleAutoSync}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  autoSyncActualHours
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                    : 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200'
                }`}
                title="When ON, saved punches automatically update the Actual Hours column in the Daily & RO Tracker"
              >
                <span className={`w-2 h-2 rounded-full ${autoSyncActualHours ? 'bg-emerald-600' : 'bg-slate-400'}`} />
                <span>Auto-Sync Actual Hrs: {autoSyncActualHours ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={handleSyncWeekNow}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition-colors cursor-pointer flex items-center gap-1.5"
                title="Push this week's combined tech hours into the Daily Sales & RO Count Tracker Actual Hours column"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Week to Actual Hrs</span>
              </button>
            </>
          )}
        </div>
      </div>

      {calculatorMode === 'SCRATCHPAD' ? (
        <>
          {/* Scratchpad Header / Total Banner */}
          <div className="bg-white p-4 rounded-xl border-2 border-indigo-600 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 flex-1 max-w-md">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black text-indigo-900 uppercase tracking-wider">
                  Quick Time Scratchpad (Non-Tech Staff)
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Not Counted in Tech / Shop Actuals
                </span>
              </div>
              <input
                type="text"
                value={scratchpadLabel}
                onChange={e => setScratchpadLabel(e.target.value)}
                placeholder="Optional name or note (e.g. Advisor, Parts, Porter)..."
                className="w-full px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-slate-50 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex items-center gap-5">
              <div className="text-right">
                <div className="flex items-baseline gap-2 justify-end">
                  <span className="text-4xl font-black text-indigo-700 font-mono tracking-tight">
                    {scratchpadTotalHours.toFixed(2)}
                  </span>
                  <span className="text-sm font-bold text-slate-600">hrs</span>
                </div>
                <div className="text-xs text-slate-500 font-medium">
                  {formatMinutesToHoursMins(scratchpadTotalMinutes)} exact
                </div>
              </div>

              <div className="h-8 w-px bg-slate-200 hidden sm:block" />

              <button
                type="button"
                onClick={handleClearScratchpadAll}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-2 transition-all cursor-pointer shadow-2xs"
                title="Clear all scratchpad inputs for the next employee"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Scratchpad</span>
              </button>
            </div>
          </div>

          {/* 7-DAY SCRATCHPAD PUNCH TABLE */}
          <div className="bg-white rounded-xl border-2 border-slate-800 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px] font-black uppercase tracking-wider">
                    <th className="px-4 py-3 w-40">Day</th>
                    <th className="px-4 py-3 text-center bg-slate-800 border-l border-r border-slate-700" colSpan={2}>
                      Shift 1
                    </th>
                    <th className="px-4 py-3 text-center bg-slate-850 border-r border-slate-700" colSpan={2}>
                      Shift 2
                    </th>
                    <th className="px-3 py-3 text-center w-36">Day Total</th>
                    <th className="px-3 py-3 text-center w-16">Clear</th>
                  </tr>
                  <tr className="bg-slate-100 border-b border-slate-300 text-[10px] font-bold text-slate-600 uppercase">
                    <th className="px-4 py-2">Wed – Tue</th>
                    <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/60">IN</th>
                    <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/60 border-r border-slate-300">OUT</th>
                    <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/30">IN</th>
                    <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/30 border-r border-slate-300">OUT</th>
                    <th className="px-3 py-2 text-center">Hours</th>
                    <th className="px-3 py-2 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {scratchpadDays.map((day, idx) => {
                    const calc = scratchpadCalculations[idx];
                    const hasHours = calc.totalMin > 0;
                    const isWeekend = day.dayName === 'Saturday' || day.dayName === 'Sunday';
                    return (
                      <tr
                        key={day.dayName}
                        className={`transition-colors ${
                          hasHours
                            ? 'bg-indigo-50/40 hover:bg-indigo-50/70'
                            : isWeekend
                            ? 'bg-slate-50/60 hover:bg-slate-100/60'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className={`w-2 h-2 rounded-full ${hasHours ? 'bg-indigo-600' : 'bg-slate-300'}`} />
                            <span>{day.dayName}</span>
                          </div>
                        </td>
                        {PUNCH_FIELDS.map((field, fIdx) => (
                          <td
                            key={field}
                            className={`px-2 py-2 text-center ${
                              fIdx < 2 ? 'bg-slate-50/40' : 'bg-slate-50/20'
                            } ${fIdx === 1 || fIdx === 3 ? 'border-r border-slate-200' : ''}`}
                          >
                            <input
                              id={`scratchpad-input-${idx * 4 + fIdx}`}
                              type="text"
                              inputMode="numeric"
                              value={day[field]}
                              onChange={e => handleScratchpadChange(idx, field, e.target.value)}
                              onBlur={e => handleScratchpadBlur(idx, field, e.target.value)}
                              onKeyDown={e => handleScratchpadKeyDown(e, idx, field)}
                              onFocus={e => e.target.select()}
                              placeholder="00:00"
                              maxLength={5}
                              className="w-24 text-xs font-mono font-bold px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none shadow-2xs"
                              title={`${day.dayName} ${field.toUpperCase()} (Press Enter to advance)`}
                            />
                          </td>
                        ))}
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <div className="font-mono text-sm font-black text-slate-900">
                            {calc.decimalHours.toFixed(2)} <span className="text-[10px] font-normal text-slate-500">hrs</span>
                          </div>
                          <div className="text-[10px] text-slate-500 font-medium">
                            {calc.formattedHrmin}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleClearScratchpadDay(idx)}
                            disabled={!day.in1 && !day.out1 && !day.in2 && !day.out2}
                            className="p-1.5 rounded text-slate-400 hover:text-slate-700 disabled:opacity-20 hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Clear day"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-900 text-white font-bold border-t-2 border-slate-950">
                    <td className="px-4 py-3 font-black text-xs uppercase tracking-wider">
                      Total:
                    </td>
                    <td colSpan={4} className="px-4 py-3 text-xs text-slate-300 text-center">
                      {scratchpadLabel.trim()
                        ? `Scratchpad Total — ${scratchpadLabel.trim()}`
                        : 'Scratchpad Weekly Total (Standalone — Does not sync to Shop Actuals)'}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <div className="font-mono text-base font-black text-indigo-300">
                        {scratchpadTotalHours.toFixed(2)} hrs
                      </div>
                      <div className="text-[10px] text-slate-400 font-medium">
                        {formatMinutesToHoursMins(scratchpadTotalMinutes)}
                      </div>
                    </td>
                    <td className="px-2 py-3 text-center">
                      <button
                        type="button"
                        onClick={handleClearScratchpadAll}
                        className="text-slate-400 hover:text-slate-200 transition-colors p-1 cursor-pointer"
                        title="Clear scratchpad"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>

      {/* Pay Period (Wed–Tue) & Technician Selector Card */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        {/* Row 1: Pay Period Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2 flex-wrap">
            <Calendar className="w-4 h-4 text-blue-600" />
            <span className="text-xs font-black uppercase tracking-wider text-slate-600">
              Wed–Tue Week:
            </span>
            <span className="text-xs sm:text-sm font-black text-slate-900 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
              {selectedPeriod.label.replace('Pay Period: ', '')}
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              ({selectedPeriod.startDate} → {selectedPeriod.endDate})
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedWeekStart(shiftIsoDate(selectedPeriod.startDate, -7))}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer border border-slate-200"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev Week</span>
            </button>

            <input
              type="date"
              value={selectedPeriod.startDate}
              onChange={(e) => {
                if (!e.target.value) return;
                const p = getWedTueWeekPeriodForDate(e.target.value);
                setSelectedWeekStart(p.startDate);
              }}
              aria-label="Jump to pay period containing date"
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold text-slate-800"
            />

            <button
              type="button"
              onClick={() => setSelectedWeekStart(shiftIsoDate(selectedPeriod.startDate, 7))}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer border border-slate-200"
            >
              <span>Next Week</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {selectedPeriod.startDate !== currentPeriod.startDate && (
              <button
                type="button"
                onClick={() => setSelectedWeekStart(currentPeriod.startDate)}
                className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold cursor-pointer"
              >
                Current Week
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Technician Selector Pills */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1 mr-1">
              <Users className="w-3.5 h-3.5 text-emerald-600" />
              <span>Technician:</span>
            </span>

            {techRoster.map(name => {
              const isSelected = normalizeTechKey(name) === normalizeTechKey(selectedTechName);
              const hrs = techWeeklyHoursMap.get(normalizeTechKey(name)) || 0;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => setSelectedTechName(name)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : hrs > 0
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{name}</span>
                  {hrs > 0 && (
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                        isSelected
                          ? 'bg-emerald-500 text-slate-950 font-black'
                          : 'bg-emerald-200/80 text-emerald-950 font-bold'
                      }`}
                    >
                      {hrs.toFixed(2)}h
                    </span>
                  )}
                </button>
              );
            })}

            {isAddingTech ? (
              <form onSubmit={handleAddCustomTech} className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={newTechNameInput}
                  onChange={e => setNewTechNameInput(e.target.value)}
                  placeholder="Tech Name..."
                  autoFocus
                  className="px-2 py-1 text-xs font-bold border border-blue-400 rounded-lg bg-white text-slate-900 focus:outline-hidden w-36"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 bg-blue-600 text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingTech(false);
                    setNewTechNameInput('');
                  }}
                  className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddingTech(true)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-dashed border-slate-300 text-slate-600 hover:text-slate-900 hover:border-slate-400 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Tech</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Primary Result Banner with Tech Total & Combined Shop Total */}
      <div className="bg-white p-4 rounded-xl border-2 border-slate-900 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            {selectedTechName} — Weekly Hours
          </div>
          <div className="text-xs text-slate-500 font-medium mt-0.5">
            {formatMinutesToHoursMins(totalWeeklyMinutes)} exact • Combined Shop Total this week:{' '}
            <span className="font-mono font-black text-blue-700">{shopWeekTotalHours.toFixed(2)} hrs</span>
          </div>
        </div>

        <div className="flex items-center gap-5">
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-black text-emerald-700 font-mono tracking-tight">
              {totalWeeklyHours.toFixed(2)}
            </span>
            <span className="text-sm font-bold text-slate-600">hrs</span>
          </div>

          <div className="h-8 w-px bg-slate-200 hidden sm:block" />

          <button
            type="button"
            onClick={handleClearAll}
            className="px-4 py-2 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-2 transition-all cursor-pointer shadow-2xs hover:shadow"
            title="Clear this technician's punches for this week"
          >
            <Trash2 className="w-3.5 h-3.5 text-slate-300" />
            <span>Clear Tech Week</span>
          </button>
        </div>
      </div>

      {/* 7-DAY TIME CLOCK CALCULATOR (IN - OUT - IN - OUT) */}
      <div className="bg-white rounded-xl border-2 border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] font-black uppercase tracking-wider">
                <th className="px-4 py-3 w-44">Day &amp; Date</th>
                <th className="px-4 py-3 text-center bg-slate-800 border-l border-r border-slate-700" colSpan={2}>
                  Shift 1
                </th>
                <th className="px-4 py-3 text-center bg-slate-850 border-r border-slate-700" colSpan={2}>
                  Shift 2
                </th>
                <th className="px-3 py-3 text-center w-32">Tech Total</th>
                <th className="px-3 py-3 text-center w-32 bg-blue-950/70 border-l border-slate-700">
                  All Techs Day
                </th>
                <th className="px-3 py-3 text-center w-16">Clear</th>
              </tr>
              <tr className="bg-slate-100 border-b border-slate-300 text-[10px] font-bold text-slate-600 uppercase">
                <th className="px-4 py-2">Wed – Tue</th>
                <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/60">IN</th>
                <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/60 border-r border-slate-300">OUT</th>
                <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/30">IN</th>
                <th className="px-3 py-2 text-center text-slate-800 bg-slate-200/30 border-r border-slate-300">OUT</th>
                <th className="px-3 py-2 text-center">Hours</th>
                <th className="px-3 py-2 text-center bg-blue-50 text-blue-900 border-l border-slate-300">Shop Actual</th>
                <th className="px-3 py-2 text-center"></th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 text-xs">
              {days.map((day, idx) => {
                const calc = dailyCalculations[idx];
                const hasHours = calc.totalMin > 0;
                const isWeekend = day.dayName === 'Saturday' || day.dayName === 'Sunday';
                const isToday = day.date === todayIso;
                const shopAgg = dailyAggregates[day.date];

                return (
                  <tr
                    key={day.date}
                    className={`transition-colors ${
                      hasHours
                        ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                        : isWeekend
                        ? 'bg-slate-50/60 hover:bg-slate-100/60'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    {/* Day Name & Exact Date */}
                    <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${hasHours ? 'bg-emerald-600' : 'bg-slate-300'}`} />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span>{day.dayName}</span>
                            {isToday && (
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-blue-600 text-white">
                                Today
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 font-semibold">
                            {day.date}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Shift 1 IN */}
                    <td className="px-2 py-2 text-center bg-slate-50/40">
                      <input
                        id={`punch-input-${idx * 4 + 0}`}
                        type="text"
                        inputMode="numeric"
                        value={day.in1}
                        onChange={e => handlePunchChange(idx, 'in1', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'in1', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, 'in1')}
                        onFocus={e => {
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className="w-24 text-xs font-mono font-bold px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none shadow-2xs"
                        title={`${day.dayName} (${day.date}) Shift 1 IN (Press Enter to advance)`}
                      />
                    </td>

                    {/* Shift 1 OUT */}
                    <td className="px-2 py-2 text-center bg-slate-50/40 border-r border-slate-200">
                      <input
                        id={`punch-input-${idx * 4 + 1}`}
                        type="text"
                        inputMode="numeric"
                        value={day.out1}
                        onChange={e => handlePunchChange(idx, 'out1', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'out1', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, 'out1')}
                        onFocus={e => {
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className="w-24 text-xs font-mono font-bold px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none shadow-2xs"
                        title={`${day.dayName} (${day.date}) Shift 1 OUT (Press Enter to advance)`}
                      />
                    </td>

                    {/* Shift 2 IN */}
                    <td className="px-2 py-2 text-center bg-slate-50/20">
                      <input
                        id={`punch-input-${idx * 4 + 2}`}
                        type="text"
                        inputMode="numeric"
                        value={day.in2}
                        onChange={e => handlePunchChange(idx, 'in2', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'in2', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, 'in2')}
                        onFocus={e => {
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className="w-24 text-xs font-mono font-bold px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none shadow-2xs"
                        title={`${day.dayName} (${day.date}) Shift 2 IN (Press Enter to advance)`}
                      />
                    </td>

                    {/* Shift 2 OUT */}
                    <td className="px-2 py-2 text-center bg-slate-50/20 border-r border-slate-200">
                      <input
                        id={`punch-input-${idx * 4 + 3}`}
                        type="text"
                        inputMode="numeric"
                        value={day.out2}
                        onChange={e => handlePunchChange(idx, 'out2', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'out2', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, 'out2')}
                        onFocus={e => {
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className="w-24 text-xs font-mono font-bold px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none shadow-2xs"
                        title={`${day.dayName} (${day.date}) Shift 2 OUT (Press Enter to advance)`}
                      />
                    </td>

                    {/* Tech Daily Total Output */}
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <div className="font-mono text-sm font-black text-slate-900">
                        {calc.decimalHours.toFixed(2)} <span className="text-[10px] font-normal text-slate-500">hrs</span>
                      </div>
                      <div className="text-[10px] text-slate-500 font-medium">
                        {calc.formattedHrmin}
                      </div>
                    </td>

                    {/* All Techs Combined Daily Total */}
                    <td
                      className="px-3 py-2 text-center whitespace-nowrap bg-blue-50/40 border-l border-slate-200"
                      title={
                        shopAgg && shopAgg.techBreakdown.length > 0
                          ? shopAgg.techBreakdown.map(t => `${t.techName}: ${t.hours.toFixed(2)}h`).join('\n')
                          : 'No technicians logged for this date yet'
                      }
                    >
                      {shopAgg && shopAgg.totalHours > 0 ? (
                        <div>
                          <div className="font-mono text-xs font-black text-blue-800">
                            {shopAgg.totalHours.toFixed(2)} hrs
                          </div>
                          <div className="text-[10px] text-blue-600 font-semibold">
                            {shopAgg.techBreakdown.length} {shopAgg.techBreakdown.length === 1 ? 'tech' : 'techs'}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-300 font-mono">--</span>
                      )}
                    </td>

                    {/* Row Clear */}
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleClearDay(idx)}
                        disabled={!day.in1 && !day.out1 && !day.in2 && !day.out2}
                        className="p-1.5 rounded text-slate-400 hover:text-slate-700 disabled:opacity-20 hover:bg-slate-100 transition-colors cursor-pointer"
                        title="Clear day"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Table Footer: Total Row */}
            <tfoot>
              <tr className="bg-slate-900 text-white font-bold border-t-2 border-slate-950">
                <td className="px-4 py-3 font-black text-xs uppercase tracking-wider">
                  Total:
                </td>
                <td colSpan={4} className="px-4 py-3 text-xs text-slate-400 text-center">
                  7-Day Hours ({selectedTechName} vs. All Techs Combined)
                </td>
                <td className="px-3 py-3 text-center">
                  <div className="font-mono text-base font-black text-emerald-400">
                    {totalWeeklyHours.toFixed(2)} hrs
                  </div>
                  <div className="text-[10px] text-slate-400 font-medium">
                    {formatMinutesToHoursMins(totalWeeklyMinutes)}
                  </div>
                </td>
                <td className="px-3 py-3 text-center bg-blue-950/60 border-l border-slate-700">
                  <div className="font-mono text-base font-black text-blue-300">
                    {shopWeekTotalHours.toFixed(2)} hrs
                  </div>
                  <div className="text-[10px] text-blue-400 font-medium">
                    Shop Total
                  </div>
                </td>
                <td className="px-2 py-3 text-center">
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="text-slate-400 hover:text-slate-200 transition-colors p-1 cursor-pointer"
                    title="Clear all punches for this tech"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Daily Shop Rollup Summary Strip */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-black uppercase tracking-wider text-slate-700">
            Daily Shop Hours Breakdown ({selectedPeriod.label.replace('Pay Period: ', '')})
          </div>
          <div className="text-[11px] text-slate-500">
            Summed across all technicians • Feeds Daily Sales &amp; RO Count Tracker Actual Hours
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {days.map(d => {
            const agg = dailyAggregates[d.date];
            const hrs = agg ? agg.totalHours : 0;
            return (
              <div
                key={d.date}
                className={`p-2.5 rounded-lg border text-xs ${
                  hrs > 0
                    ? 'bg-blue-50/70 border-blue-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">{d.dayName.slice(0, 3)}</span>
                  <span className="text-[10px] font-mono text-slate-500">{d.date.slice(5)}</span>
                </div>
                <div className={`text-base font-mono font-black mt-1 ${hrs > 0 ? 'text-blue-800' : 'text-slate-400'}`}>
                  {hrs.toFixed(2)}h
                </div>
                {agg && agg.techBreakdown.length > 0 ? (
                  <div className="mt-1 space-y-0.5 text-[10px] text-slate-600">
                    {agg.techBreakdown.map(tb => (
                      <div key={tb.techName} className="flex justify-between gap-1 truncate">
                        <span className="truncate">{tb.techName.split(' ')[0]}</span>
                        <span className="font-mono font-bold">{tb.hours.toFixed(1)}h</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-400 mt-1">No punches</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Action Bottom Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
          <span>Press</span>
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-white border border-slate-300 rounded shadow-2xs text-slate-800">
            Enter ↵
          </kbd>
          <span>to advance to the next punch</span>
        </div>

        <button
          type="button"
          onClick={handleClearAll}
          className="px-4 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 flex items-center gap-2 transition-colors cursor-pointer shadow-2xs"
          title="Clear all inputs for this tech and week"
        >
          <Trash2 className="w-3.5 h-3.5 text-slate-500" />
          <span>Clear Tech Week</span>
        </button>
      </div>
        </>
      )}
    </div>
  );
};
