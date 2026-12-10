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
  Calculator,
  Lock,
  Unlock,
  Key,
  Eye,
  EyeOff,
  AlertCircle,
  ShieldCheck,
  X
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
  loadLockedTimeCardWeeksFromLocal,
  saveLockedTimeCardWeeksToLocal,
  computeDailyTimeCardAggregates,
  buildTimeCardTechnicianRoster,
  makeTimeCardId,
  normalizeTechKey,
  applyTimeCardActualHoursToWeeks
} from '../utils/timeCardCalculations';
import {
  getWedTueWeekPeriodForDate,
  ensureDailySalesRange,
  normalizeDailySalesRecord,
  isWeekendIsoDate,
  hasDailySalesActivity
} from '../utils/dailySalesCalculations';
import { DailySalesRecord } from '../types/dailySales';
import { ProfitabilityWeek } from '../types/employeeProfitability';
import {
  syncTechTimeCardsToCloud,
  subscribeToTechTimeCards,
  syncDailySalesToCloud,
  subscribeToProfitabilityWeeks,
  syncProfitabilityWeeksToCloud
} from '../lib/firestoreSync';

const STORAGE_KEY_DAILY_SALES = 'dealership_daily_sales_records_v1';
const STORAGE_KEY_PROFITABILITY_WEEKS = 'dealership_employee_profitability_weeks_v5_techs_only';
const STORAGE_KEY_SCRATCHPAD = 'dealership_time_card_scratchpad_v1';
const SCRATCHPAD_DAY_NAMES = ['Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday'];
// Display order on Tech Time Card only (stored days array remains chronological Wed–Tue):
// 0=Wednesday, 1=Thursday, 2=Friday, 5=Monday, 6=Tuesday, 3=Saturday, 4=Sunday
const TECH_CARD_DISPLAY_DAY_INDICES = [0, 1, 2, 5, 6, 3, 4] as const;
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
          .map((r: any) => normalizeDailySalesRecord(r))
          .filter((r: DailySalesRecord) => !isWeekendIsoDate(r.date) || hasDailySalesActivity(r));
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
    const isWeekend = isWeekendIsoDate(dateStr);
    const existing = recordMap.get(dateStr);

    if (existing) {
      const prevActual = Number(existing.actualHours) || 0;
      if (Math.abs(prevActual - nextActual) > 0.001) {
        const nextRec: DailySalesRecord = {
          ...existing,
          actualHours: nextActual,
          updatedAt: now
        };
        if (isWeekend && !hasDailySalesActivity(nextRec)) {
          recordMap.delete(dateStr);
        } else {
          recordMap.set(dateStr, nextRec);
        }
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

function loadProfitabilityWeeksFromLocal(): ProfitabilityWeek[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_PROFITABILITY_WEEKS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as ProfitabilityWeek[];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function pushWeekHoursToProfitabilityLedger(
  targetWeekStartDates: string[],
  cards: TechTimeCardEntry[],
  options?: {
    cachedCloudWeeks?: ProfitabilityWeek[] | null;
    onlyTechKey?: string;
    includeZeroWhenCardPresent?: boolean;
    onWeeksUpdated?: (updated: ProfitabilityWeek[]) => void;
  }
): { updatedRowsCount: number } {
  const uniqueWeeks = Array.from(new Set(targetWeekStartDates.filter(Boolean)));
  if (uniqueWeeks.length === 0) return { updatedRowsCount: 0 };

  const sourceWeeks =
    options?.cachedCloudWeeks && options.cachedCloudWeeks.length > 0
      ? options.cachedCloudWeeks
      : loadProfitabilityWeeksFromLocal();

  if (!sourceWeeks || sourceWeeks.length === 0) return { updatedRowsCount: 0 };

  let currentWeeks = sourceWeeks;
  let totalUpdatedRows = 0;

  uniqueWeeks.forEach(weekStart => {
    const res = applyTimeCardActualHoursToWeeks(currentWeeks, cards, {
      forceWeekStart: weekStart,
      onlyTechKey: options?.onlyTechKey,
      includeZeroWhenCardPresent: options?.includeZeroWhenCardPresent,
      skipLockedWeeks: true
    });
    if (res.updatedRowsCount > 0) {
      currentWeeks = res.weeks;
      totalUpdatedRows += res.updatedRowsCount;
    }
  });

  if (totalUpdatedRows > 0) {
    try {
      localStorage.setItem(STORAGE_KEY_PROFITABILITY_WEEKS, JSON.stringify(currentWeeks));
    } catch {
      // ignore
    }
    options?.onWeeksUpdated?.(currentWeeks);
    void syncProfitabilityWeeksToCloud(currentWeeks);
  }

  return { updatedRowsCount: totalUpdatedRows };
}

export const TimeCardCalculator: React.FC<TimeCardCalculatorProps> = ({ onBackToDashboard }) => {
  const {
    currentUser,
    users,
    profitLedgerPassword,
    verifyProfitLedgerPassword,
    updateProfitLedgerPassword
  } = useApp();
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

  // Persistent saved cards & locked pay-period weeks across all techs & weeks
  const [cards, setCards] = useState<TechTimeCardEntry[]>(() => loadTechTimeCardsFromLocal());
  const [lockedWeeks, setLockedWeeks] = useState<string[]>(() => loadLockedTimeCardWeeksFromLocal());
  const [temporarilyUnlockedWeeks, setTemporarilyUnlockedWeeks] = useState<Set<string>>(() => new Set());
  const [temporarilyUnlockedCardIds, setTemporarilyUnlockedCardIds] = useState<Set<string>>(() => new Set());

  // Profit Ledger Password unlock modal state
  const [unlockModalScope, setUnlockModalScope] = useState<'WEEK' | 'CARD' | null>(null);
  const [unlockPasswordInput, setUnlockPasswordInput] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [setupNewPassword, setSetupNewPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const unlockInputRef = useRef<HTMLInputElement>(null);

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

  // Live Profitability Ledger roster & weeks (keeps authoritative full names & actualHours synced)
  const [ledgerTechNames, setLedgerTechNames] = useState<string[] | undefined>(undefined);
  const latestProfitabilityWeeksRef = useRef<ProfitabilityWeek[] | null>(loadProfitabilityWeeksFromLocal());

  useEffect(() => {
    const unsubscribe = subscribeToProfitabilityWeeks((cloudWeeks) => {
      if (cloudWeeks && Array.isArray(cloudWeeks) && cloudWeeks.length > 0) {
        latestProfitabilityWeeksRef.current = cloudWeeks;
        if (cloudWeeks[0]?.rows) {
          const names = cloudWeeks[0].rows
            .map(r => (r?.name || '').trim())
            .filter(Boolean);
          if (names.length > 0) {
            setLedgerTechNames(names);
          }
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
  const latestLockedWeeksRef = useRef<string[]>(lockedWeeks);
  const pendingLedgerSyncTargetsRef = useRef<{ weekStarts: Set<string>; techKeys: Set<string> }>({
    weekStarts: new Set(),
    techKeys: new Set()
  });

  useEffect(() => {
    latestCardsRef.current = cards;
  }, [cards]);

  useEffect(() => {
    latestLockedWeeksRef.current = lockedWeeks;
  }, [lockedWeeks]);

  const flushCloudSync = useCallback(() => {
    if (pendingCloudTimerRef.current) {
      clearTimeout(pendingCloudTimerRef.current);
      pendingCloudTimerRef.current = null;
    }
    const pendingTargets = pendingLedgerSyncTargetsRef.current;
    if (pendingTargets.weekStarts.size > 0) {
      const targetWeekStarts = Array.from(pendingTargets.weekStarts);
      const targetTechKeys = Array.from(pendingTargets.techKeys);
      pendingTargets.weekStarts.clear();
      pendingTargets.techKeys.clear();
      targetTechKeys.forEach(techKey => {
        pushWeekHoursToProfitabilityLedger(targetWeekStarts, latestCardsRef.current, {
          cachedCloudWeeks: latestProfitabilityWeeksRef.current,
          onlyTechKey: techKey,
          includeZeroWhenCardPresent: true,
          onWeeksUpdated: updated => {
            latestProfitabilityWeeksRef.current = updated;
          }
        });
      });
    }

    if (!hasPendingCloudWriteRef.current) return;
    hasPendingCloudWriteRef.current = false;

    inFlightCloudSyncRef.current += 1;
    lastLocalEditAtRef.current = Date.now();
    Promise.resolve(
      syncTechTimeCardsToCloud(latestCardsRef.current, latestLockedWeeksRef.current)
    ).finally(() => {
      inFlightCloudSyncRef.current = Math.max(0, inFlightCloudSyncRef.current - 1);
      lastLocalEditAtRef.current = Date.now();
    });
  }, []);

  useEffect(() => {
    return () => {
      flushCloudSync();
    };
  }, [flushCloudSync]);

  // Real-time Firestore listener for Time Cards & locked weeks
  useEffect(() => {
    const unsubscribe = subscribeToTechTimeCards((cloudCards, meta) => {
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
      if (cloudCards && Array.isArray(cloudCards)) {
        const normalized = cloudCards
          .map(c => normalizeTimeCardEntry(c))
          .filter((c): c is TechTimeCardEntry => c !== null);
        latestCardsRef.current = normalized;
        setCards(normalized);
        saveTechTimeCardsToLocal(normalized);
      }
      if (meta?.lockedWeeks && Array.isArray(meta.lockedWeeks)) {
        latestLockedWeeksRef.current = meta.lockedWeeks;
        setLockedWeeks(meta.lockedWeeks);
        saveLockedTimeCardWeeksToLocal(meta.lockedWeeks);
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

      if (autoSyncActualHours && options?.syncDates && options.syncDates.length > 0) {
        pushDatesToDailySalesActualHours(options.syncDates, updatedCards);
        options.syncDates.forEach(d => {
          pendingLedgerSyncTargetsRef.current.weekStarts.add(getWedTueWeekPeriodForDate(d).startDate);
        });
        pendingLedgerSyncTargetsRef.current.techKeys.add(normalizeTechKey(selectedTechName));
      }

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
    [autoSyncActualHours, flushCloudSync, selectedTechName]
  );

  // Active time card for selected tech + selected week
  const activeCard = useMemo(() => {
    const targetId = makeTimeCardId(selectedPeriod.startDate, selectedTechName);
    const existing = cards.find(c => c.id === targetId);
    return existing || createBlankTimeCard(selectedPeriod.startDate, selectedTechName);
  }, [cards, selectedPeriod.startDate, selectedTechName]);

  const days = activeCard.days;

  // Lock state for current week and current tech card
  const isWeekLockedInStorage = lockedWeeks.includes(selectedPeriod.startDate);
  const isCardLockedInStorage = Boolean(activeCard.isLocked);
  const isWeekTempUnlocked = temporarilyUnlockedWeeks.has(selectedPeriod.startDate);
  const isCardTempUnlocked = temporarilyUnlockedCardIds.has(activeCard.id);
  const isLockedByWeek = isWeekLockedInStorage && !isWeekTempUnlocked;
  const isLockedByCard = isCardLockedInStorage && !isCardTempUnlocked;
  const isEffectiveLocked = isLockedByWeek || isLockedByCard;
  const isTemporarilyUnlocked =
    (isWeekLockedInStorage && isWeekTempUnlocked) ||
    (isCardLockedInStorage && isCardTempUnlocked);

  // Auto re-lock temporary unlocks when changing weeks or leaving Tech Time Cards tab
  useEffect(() => {
    setTemporarilyUnlockedWeeks(new Set());
    setTemporarilyUnlockedCardIds(new Set());
  }, [selectedPeriod.startDate, calculatorMode]);

  useEffect(() => {
    setTemporarilyUnlockedCardIds(new Set());
  }, [selectedTechName]);

  // Daily aggregates across ALL techs
  const dailyAggregates = useMemo(() => computeDailyTimeCardAggregates(cards), [cards]);

  // Weekly hours & lock status per tech for badge display in the tech selector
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

  const techCardLockedMap = useMemo(() => {
    const map = new Map<string, boolean>();
    cards
      .filter(c => c.weekStartDate === selectedPeriod.startDate && Boolean(c.isLocked))
      .forEach(c => {
        map.set(normalizeTechKey(c.techName), true);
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
      if (!hasAnyPunch && !existing.isLocked) {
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

  const persistLockedWeeks = useCallback((nextWeeks: string[]) => {
    const deduped = Array.from(new Set(nextWeeks));
    latestLockedWeeksRef.current = deduped;
    setLockedWeeks(deduped);
    saveLockedTimeCardWeeksToLocal(deduped);
    inFlightCloudSyncRef.current += 1;
    lastLocalEditAtRef.current = Date.now();
    Promise.resolve(
      syncTechTimeCardsToCloud(latestCardsRef.current, deduped)
    ).finally(() => {
      inFlightCloudSyncRef.current = Math.max(0, inFlightCloudSyncRef.current - 1);
      lastLocalEditAtRef.current = Date.now();
    });
  }, []);

  const handleOpenUnlockModal = useCallback(
    (preferredScope?: 'WEEK' | 'CARD') => {
      const scope = preferredScope || (isLockedByWeek ? 'WEEK' : 'CARD');
      setUnlockModalScope(scope);
      setUnlockPasswordInput('');
      setUnlockError('');
      setShowUnlockPassword(false);
      setSetupNewPassword('');
      setSetupConfirmPassword('');
      setTimeout(() => {
        unlockInputRef.current?.focus();
      }, 80);
    },
    [isLockedByWeek]
  );

  const handleLockWholeWeek = () => {
    if (isWeekLockedInStorage && !isWeekTempUnlocked) return;
    const nextWeeks = Array.from(new Set([...lockedWeeks, selectedPeriod.startDate]));
    setTemporarilyUnlockedWeeks(prev => {
      const next = new Set(prev);
      next.delete(selectedPeriod.startDate);
      return next;
    });
    persistLockedWeeks(nextWeeks);
    triggerToast(`Whole week locked (${selectedPeriod.label.replace('Pay Period: ', '')}). Profit Ledger password required to edit.`);
  };

  const handleLockTechCard = () => {
    const currentList = latestCardsRef.current;
    const targetId = makeTimeCardId(selectedPeriod.startDate, selectedTechName);
    const existing = currentList.find(c => c.id === targetId) || createBlankTimeCard(selectedPeriod.startDate, selectedTechName);
    const now = new Date().toISOString();
    const lockedCard: TechTimeCardEntry = {
      ...existing,
      id: targetId,
      weekStartDate: selectedPeriod.startDate,
      weekEndDate: selectedPeriod.endDate,
      weekLabel: selectedPeriod.label,
      techName: selectedTechName.trim(),
      isLocked: true,
      lockedAt: now,
      lockedBy: currentUser.name,
      updatedAt: now,
    };
    const exists = currentList.some(c => c.id === targetId);
    const updatedList = exists
      ? currentList.map(c => (c.id === targetId ? lockedCard : c))
      : [lockedCard, ...currentList];

    setTemporarilyUnlockedCardIds(prev => {
      const next = new Set(prev);
      next.delete(targetId);
      return next;
    });
    saveCards(updatedList, { immediate: true });
    triggerToast(`Locked ${selectedTechName}'s week card. Profit Ledger password required to edit.`);
  };

  const handleRelock = () => {
    setTemporarilyUnlockedWeeks(prev => {
      const next = new Set(prev);
      next.delete(selectedPeriod.startDate);
      return next;
    });
    setTemporarilyUnlockedCardIds(prev => {
      const next = new Set(prev);
      next.delete(activeCard.id);
      return next;
    });
    triggerToast('Time card re-locked.');
  };

  const handleRemovePermanentLock = () => {
    if (isWeekLockedInStorage && isWeekTempUnlocked) {
      const nextWeeks = lockedWeeks.filter(w => w !== selectedPeriod.startDate);
      persistLockedWeeks(nextWeeks);
      setTemporarilyUnlockedWeeks(prev => {
        const next = new Set(prev);
        next.delete(selectedPeriod.startDate);
        return next;
      });
    }
    if (isCardLockedInStorage && isCardTempUnlocked) {
      const currentList = latestCardsRef.current;
      const targetId = activeCard.id;
      const existing = currentList.find(c => c.id === targetId);
      if (existing) {
        const hasAnyPunch = existing.days.some(
          d => d.in1.trim() || d.out1.trim() || d.in2.trim() || d.out2.trim()
        );
        const updatedList = hasAnyPunch
          ? currentList.map(c => {
              if (c.id !== targetId) return c;
              const { isLocked: _l, lockedAt: _la, lockedBy: _lb, ...rest } = c;
              return { ...rest, updatedAt: new Date().toISOString() };
            })
          : currentList.filter(c => c.id !== targetId);
        saveCards(updatedList, { immediate: true });
      }
      setTemporarilyUnlockedCardIds(prev => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
    }
    triggerToast('Lock removed. You can re-lock anytime after finishing edits.');
  };

  const completeUnlockGrant = () => {
    if (isWeekLockedInStorage) {
      setTemporarilyUnlockedWeeks(prev => new Set(prev).add(selectedPeriod.startDate));
    }
    if (isCardLockedInStorage) {
      setTemporarilyUnlockedCardIds(prev => new Set(prev).add(activeCard.id));
    }
    setUnlockModalScope(null);
    setUnlockPasswordInput('');
    setUnlockError('');
    triggerToast('Unlocked with Profit Ledger password. Click "Done — Re-Lock" when finished.');
  };

  const handleSubmitUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');

    if (!profitLedgerPassword) {
      const cleanNew = setupNewPassword.trim();
      if (!cleanNew) {
        setUnlockError('Please enter a Profit Ledger password.');
        return;
      }
      if (cleanNew.length < 4) {
        setUnlockError('Password must be at least 4 characters.');
        return;
      }
      if (setupNewPassword !== setupConfirmPassword) {
        setUnlockError('Passwords do not match.');
        return;
      }
      const saved = updateProfitLedgerPassword(cleanNew);
      if (!saved) {
        setUnlockError('Failed to save password. Please try again.');
        return;
      }
      completeUnlockGrant();
      return;
    }

    if (!unlockPasswordInput.trim()) {
      setUnlockError('Please enter your Profit Ledger password.');
      unlockInputRef.current?.focus();
      return;
    }

    if (!verifyProfitLedgerPassword(unlockPasswordInput)) {
      setUnlockError('Incorrect Profit Ledger password. Please try again.');
      setUnlockPasswordInput('');
      unlockInputRef.current?.focus();
      return;
    }

    completeUnlockGrant();
  };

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
    if (isEffectiveLocked) {
      handleOpenUnlockModal();
      return;
    }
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
    if (isEffectiveLocked) return;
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
    if (isEffectiveLocked) {
      handleOpenUnlockModal();
      return;
    }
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
    if (isEffectiveLocked) {
      handleOpenUnlockModal();
      return;
    }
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
    const ledgerRes = pushWeekHoursToProfitabilityLedger([selectedPeriod.startDate], cards, {
      cachedCloudWeeks: latestProfitabilityWeeksRef.current,
      includeZeroWhenCardPresent: true,
      onWeeksUpdated: updated => {
        latestProfitabilityWeeksRef.current = updated;
      }
    });
    if (datesWithHours.length === 0 && updatedCount === 0 && ledgerRes.updatedRowsCount === 0) {
      triggerToast('No logged time card hours in this week to sync yet.');
      return;
    }
    triggerToast(
      updatedCount > 0 || ledgerRes.updatedRowsCount > 0
        ? `Synced ${updatedCount} day(s) (${totalHoursSynced.toFixed(2)} hrs) to Daily Tracker & ${ledgerRes.updatedRowsCount} tech row(s) to Profit Ledger.`
        : `Daily Tracker & Profit Ledger Actual Hours already match (${totalHoursSynced.toFixed(2)} hrs).`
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
      pushWeekHoursToProfitabilityLedger([selectedPeriod.startDate], cards, {
        cachedCloudWeeks: latestProfitabilityWeeksRef.current,
        includeZeroWhenCardPresent: false,
        onWeeksUpdated: updated => {
          latestProfitabilityWeeksRef.current = updated;
        }
      });
      triggerToast('Auto-sync ON: Punches automatically update RO Tracker & Profit Ledger Actual Hours.');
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
    displayIdx: number,
    field: 'in1' | 'out1' | 'in2' | 'out2'
  ) => {
    if (isEffectiveLocked) return;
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
      const currentFlat = displayIdx * 4 + fieldIdx;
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
      const nextDisplayIdx = (displayIdx + 1) % 7;
      const targetFlat = nextDisplayIdx * 4 + fieldIdx;
      const nextInput = document.getElementById(`punch-input-${targetFlat}`) as HTMLInputElement | null;
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const fieldIdx = PUNCH_FIELDS.indexOf(field);
      const prevDisplayIdx = (displayIdx - 1 + 7) % 7;
      const targetFlat = prevDisplayIdx * 4 + fieldIdx;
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

            {isWeekLockedInStorage ? (
              isWeekTempUnlocked ? (
                <button
                  type="button"
                  onClick={handleRelock}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Re-lock the whole week so changes require Profit Ledger password"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Done — Re-Lock Week</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenUnlockModal('WEEK')}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Whole week is locked — enter Profit Ledger password to make changes"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Week Locked • Unlock</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={handleLockWholeWeek}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                title="Lock all technicians for this Wed–Tue pay period (Profit Ledger password required to edit)"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock Whole Week</span>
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
              const isPillLocked = isWeekLockedInStorage || techCardLockedMap.get(normalizeTechKey(name));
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
                  {isPillLocked && (
                    <Lock className={`w-3 h-3 ${isSelected ? 'text-amber-300' : 'text-amber-600'}`} />
                  )}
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
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              {selectedTechName} — Weekly Hours
            </span>
            {isEffectiveLocked && (
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                <Lock className="w-3 h-3" />
                <span>{isLockedByWeek ? 'Whole Week Locked' : 'Card Locked'}</span>
              </span>
            )}
            {isTemporarilyUnlocked && (
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
                <Unlock className="w-3 h-3" />
                <span>Unlocked for Editing</span>
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 font-medium mt-0.5">
            {formatMinutesToHoursMins(totalWeeklyMinutes)} exact • Combined Shop Total this week:{' '}
            <span className="font-mono font-black text-blue-700">{shopWeekTotalHours.toFixed(2)} hrs</span>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-baseline gap-2 mr-2">
            <span className="text-4xl font-black text-emerald-700 font-mono tracking-tight">
              {totalWeeklyHours.toFixed(2)}
            </span>
            <span className="text-sm font-bold text-slate-600">hrs</span>
          </div>

          <div className="h-8 w-px bg-slate-200 hidden sm:block" />

          {isEffectiveLocked ? (
            <button
              type="button"
              onClick={() => handleOpenUnlockModal()}
              className="px-4 py-2 rounded-lg text-xs font-black bg-amber-500 hover:bg-amber-600 text-slate-950 flex items-center gap-2 transition-all cursor-pointer shadow-2xs"
              title="Enter Profit Ledger password to unlock and edit"
            >
              <Key className="w-3.5 h-3.5" />
              <span>Unlock with Password</span>
            </button>
          ) : (
            <>
              {isTemporarilyUnlocked ? (
                <>
                  <button
                    type="button"
                    onClick={handleRelock}
                    className="px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                    title="Re-lock now"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Done — Re-Lock</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRemovePermanentLock}
                    className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition-all cursor-pointer"
                    title="Keep this week unlocked without requiring a password"
                  >
                    Remove Lock
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleLockTechCard}
                  className="px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1.5 transition-all cursor-pointer"
                  title="Lock this technician's 7-day card once hours are entered"
                >
                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                  <span>Lock Card</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleClearAll}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-2 transition-all cursor-pointer shadow-2xs hover:shadow"
                title="Clear this technician's punches for this week"
              >
                <Trash2 className="w-3.5 h-3.5 text-slate-300" />
                <span>Clear Tech Week</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Lock Status Strip */}
      {isEffectiveLocked && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              {isLockedByWeek
                ? `This pay period (${selectedPeriod.label.replace('Pay Period: ', '')}) is locked. Click any box or Unlock to enter your Profit Ledger password before making changes.`
                : `${selectedTechName}'s time card is locked. Enter your Profit Ledger password to make any changes.`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleOpenUnlockModal()}
            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Unlock to Edit</span>
          </button>
        </div>
      )}

      {isTemporarilyUnlocked && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Unlocked via Profit Ledger password. Changes auto-save and the card automatically re-locks when you switch weeks or leave this screen.
            </span>
          </div>
          <button
            type="button"
            onClick={handleRelock}
            className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Done — Re-Lock</span>
          </button>
        </div>
      )}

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
                <th className="px-4 py-2">Wed–Fri • Mon–Tue • Sat–Sun</th>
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
              {TECH_CARD_DISPLAY_DAY_INDICES.map((idx, displayIdx) => {
                const day = days[idx];
                if (!day) return null;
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
                        id={`punch-input-${displayIdx * 4 + 0}`}
                        type="text"
                        inputMode="numeric"
                        readOnly={isEffectiveLocked}
                        value={day.in1}
                        onClick={() => {
                          if (isEffectiveLocked) handleOpenUnlockModal();
                        }}
                        onChange={e => handlePunchChange(idx, 'in1', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'in1', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, displayIdx, 'in1')}
                        onFocus={e => {
                          if (isEffectiveLocked) {
                            e.target.blur();
                            return;
                          }
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className={`w-24 text-xs font-mono font-bold px-2 py-1.5 border rounded-lg text-center focus:outline-none shadow-2xs ${
                          isEffectiveLocked
                            ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                            : 'bg-white border-slate-300 text-slate-900 focus:ring-2 focus:ring-emerald-500'
                        }`}
                        title={
                          isEffectiveLocked
                            ? 'Locked — click to unlock with Profit Ledger password'
                            : `${day.dayName} (${day.date}) Shift 1 IN (Press Enter to advance)`
                        }
                      />
                    </td>

                    {/* Shift 1 OUT */}
                    <td className="px-2 py-2 text-center bg-slate-50/40 border-r border-slate-200">
                      <input
                        id={`punch-input-${displayIdx * 4 + 1}`}
                        type="text"
                        inputMode="numeric"
                        readOnly={isEffectiveLocked}
                        value={day.out1}
                        onClick={() => {
                          if (isEffectiveLocked) handleOpenUnlockModal();
                        }}
                        onChange={e => handlePunchChange(idx, 'out1', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'out1', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, displayIdx, 'out1')}
                        onFocus={e => {
                          if (isEffectiveLocked) {
                            e.target.blur();
                            return;
                          }
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className={`w-24 text-xs font-mono font-bold px-2 py-1.5 border rounded-lg text-center focus:outline-none shadow-2xs ${
                          isEffectiveLocked
                            ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                            : 'bg-white border-slate-300 text-slate-900 focus:ring-2 focus:ring-emerald-500'
                        }`}
                        title={
                          isEffectiveLocked
                            ? 'Locked — click to unlock with Profit Ledger password'
                            : `${day.dayName} (${day.date}) Shift 1 OUT (Press Enter to advance)`
                        }
                      />
                    </td>

                    {/* Shift 2 IN */}
                    <td className="px-2 py-2 text-center bg-slate-50/20">
                      <input
                        id={`punch-input-${displayIdx * 4 + 2}`}
                        type="text"
                        inputMode="numeric"
                        readOnly={isEffectiveLocked}
                        value={day.in2}
                        onClick={() => {
                          if (isEffectiveLocked) handleOpenUnlockModal();
                        }}
                        onChange={e => handlePunchChange(idx, 'in2', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'in2', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, displayIdx, 'in2')}
                        onFocus={e => {
                          if (isEffectiveLocked) {
                            e.target.blur();
                            return;
                          }
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className={`w-24 text-xs font-mono font-bold px-2 py-1.5 border rounded-lg text-center focus:outline-none shadow-2xs ${
                          isEffectiveLocked
                            ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                            : 'bg-white border-slate-300 text-slate-900 focus:ring-2 focus:ring-emerald-500'
                        }`}
                        title={
                          isEffectiveLocked
                            ? 'Locked — click to unlock with Profit Ledger password'
                            : `${day.dayName} (${day.date}) Shift 2 IN (Press Enter to advance)`
                        }
                      />
                    </td>

                    {/* Shift 2 OUT */}
                    <td className="px-2 py-2 text-center bg-slate-50/20 border-r border-slate-200">
                      <input
                        id={`punch-input-${displayIdx * 4 + 3}`}
                        type="text"
                        inputMode="numeric"
                        readOnly={isEffectiveLocked}
                        value={day.out2}
                        onClick={() => {
                          if (isEffectiveLocked) handleOpenUnlockModal();
                        }}
                        onChange={e => handlePunchChange(idx, 'out2', e.target.value)}
                        onBlur={e => handlePunchBlur(idx, 'out2', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, idx, displayIdx, 'out2')}
                        onFocus={e => {
                          if (isEffectiveLocked) {
                            e.target.blur();
                            return;
                          }
                          focusedInputsRef.current += 1;
                          e.target.select();
                        }}
                        placeholder="00:00"
                        maxLength={5}
                        className={`w-24 text-xs font-mono font-bold px-2 py-1.5 border rounded-lg text-center focus:outline-none shadow-2xs ${
                          isEffectiveLocked
                            ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                            : 'bg-white border-slate-300 text-slate-900 focus:ring-2 focus:ring-emerald-500'
                        }`}
                        title={
                          isEffectiveLocked
                            ? 'Locked — click to unlock with Profit Ledger password'
                            : `${day.dayName} (${day.date}) Shift 2 OUT (Press Enter to advance)`
                        }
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
                      {isEffectiveLocked ? (
                        <button
                          type="button"
                          onClick={() => handleOpenUnlockModal()}
                          className="p-1.5 rounded text-amber-600 hover:text-amber-800 hover:bg-amber-50 transition-colors cursor-pointer"
                          title="Locked — click to unlock with Profit Ledger password"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleClearDay(idx)}
                          disabled={!day.in1 && !day.out1 && !day.in2 && !day.out2}
                          className="p-1.5 rounded text-slate-400 hover:text-slate-700 disabled:opacity-20 hover:bg-slate-100 transition-colors cursor-pointer"
                          title="Clear day"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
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
                    title={isEffectiveLocked ? 'Locked — click to unlock with Profit Ledger password' : 'Clear all punches for this tech'}
                  >
                    {isEffectiveLocked ? (
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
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
          {TECH_CARD_DISPLAY_DAY_INDICES.map(dayIdx => {
            const d = days[dayIdx];
            if (!d) return null;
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

        {isEffectiveLocked ? (
          <button
            type="button"
            onClick={() => handleOpenUnlockModal()}
            className="px-4 py-2 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-600 text-slate-950 flex items-center gap-2 transition-colors cursor-pointer shadow-2xs"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Unlock Week with Profit Ledger Password</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleClearAll}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 flex items-center gap-2 transition-colors cursor-pointer shadow-2xs"
            title="Clear all inputs for this tech and week"
          >
            <Trash2 className="w-3.5 h-3.5 text-slate-500" />
            <span>Clear Tech Week</span>
          </button>
        )}
      </div>
        </>
      )}

      {/* Profit Ledger Password Unlock Modal */}
      {unlockModalScope !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setUnlockModalScope(null);
            }
          }}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-slate-800/90 px-6 py-4 border-b border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-white tracking-tight">
                    {profitLedgerPassword
                      ? 'Unlock Time Card'
                      : 'Set Profit Ledger Password'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {unlockModalScope === 'WEEK'
                      ? `Pay Period: ${selectedPeriod.label.replace('Pay Period: ', '')}`
                      : `${selectedTechName} • ${selectedPeriod.label.replace('Pay Period: ', '')}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnlockModalScope(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors cursor-pointer"
                aria-label="Close unlock dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitUnlock} className="p-6 space-y-4">
              {profitLedgerPassword ? (
                <>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Enter your <span className="font-bold text-emerald-400">Profit Ledger password</span> to unlock and edit hours for this week.
                  </p>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Profit Ledger Password
                    </label>
                    <div className="relative">
                      <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        ref={unlockInputRef}
                        type={showUnlockPassword ? 'text' : 'password'}
                        value={unlockPasswordInput}
                        onChange={(e) => {
                          setUnlockPasswordInput(e.target.value);
                          setUnlockError('');
                        }}
                        placeholder="Enter Profit Ledger password..."
                        className="w-full pl-9 pr-10 py-2.5 bg-slate-800 border border-slate-600 rounded-xl text-sm font-bold text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => setShowUnlockPassword(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                        tabIndex={-1}
                      >
                        {showUnlockPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-amber-300 leading-relaxed">
                    No Profit Ledger password is set on this device yet. Create your Profit Ledger password below to unlock this time card and protect future edits:
                  </p>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">
                        New Profit Ledger Password / PIN
                      </label>
                      <input
                        ref={unlockInputRef}
                        type="password"
                        value={setupNewPassword}
                        onChange={(e) => {
                          setSetupNewPassword(e.target.value);
                          setUnlockError('');
                        }}
                        placeholder="At least 4 characters..."
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-xl text-sm font-bold text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">
                        Confirm Password / PIN
                      </label>
                      <input
                        type="password"
                        value={setupConfirmPassword}
                        onChange={(e) => {
                          setSetupConfirmPassword(e.target.value);
                          setUnlockError('');
                        }}
                        placeholder="Re-enter password..."
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-xl text-sm font-bold text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </>
              )}

              {unlockError && (
                <div className="flex items-center gap-2 text-xs font-bold text-red-300 bg-red-950/60 border border-red-800/80 px-3 py-2 rounded-lg">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{unlockError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnlockModalScope(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center gap-1.5 cursor-pointer shadow-lg"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>{profitLedgerPassword ? 'Unlock Week' : 'Save Password & Unlock'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
