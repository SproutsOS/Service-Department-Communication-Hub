import { TechTimeCardEntry, TimeCardDayPunch, DailyTimeCardAggregate } from '../types/timeCards';
import { ProfitabilityWeek } from '../types/employeeProfitability';
import { getWedTueWeekPeriodForDate } from './dailySalesCalculations';
import { INITIAL_MANUAL_TECHNICIANS } from './employeeProfitabilityCalculations';
import { User } from '../types';

export const STORAGE_KEY_TECH_TIME_CARDS = 'dealership_tech_time_cards_v1';
export const STORAGE_KEY_LOCKED_TIME_CARD_WEEKS = 'dealership_locked_time_card_weeks_v1';
export const STORAGE_KEY_AUTO_SYNC_TIME_CARDS = 'dealership_time_cards_auto_sync_v1';
export const STORAGE_KEY_CUSTOM_TIME_CARD_TECHS = 'dealership_time_card_custom_techs_v1';

const DAY_NAMES = ['Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday'];

export function normalizeTechKey(name: string): string {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function makeTimeCardId(weekStartDate: string, techName: string): string {
  const slug = normalizeTechKey(techName).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `${weekStartDate}__${slug || 'tech'}`;
}

export function formatIsoLocal(d: Date): string {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

export function getTodayIsoLocal(): string {
  return formatIsoLocal(new Date());
}

export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  const d = new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
  d.setDate(d.getDate() + deltaDays);
  return formatIsoLocal(d);
}

/**
 * Normalizes input string to standard military time "HH:MM" (00:00 to 23:59).
 */
export function normalizeMilitaryTime(raw: string): string {
  if (!raw) return '';
  const s = raw.trim().replace(/\s+/g, '');
  if (!s) return '';

  const colonMatch = s.match(/^(\d{1,2}):(\d{2})$/);
  if (colonMatch) {
    let h = parseInt(colonMatch[1], 10);
    const m = parseInt(colonMatch[2], 10);
    if (h >= 0 && h <= 24 && m >= 0 && m < 60) {
      if (h === 24) h = 0;
      return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`;
    }
  }

  const digitsOnly = s.match(/^(\d{1,4})$/);
  if (digitsOnly) {
    const val = digitsOnly[1];
    let h = 0;
    let m = 0;
    if (val.length === 1 || val.length === 2) {
      h = parseInt(val, 10);
      m = 0;
    } else if (val.length === 3) {
      h = parseInt(val.slice(0, 1), 10);
      m = parseInt(val.slice(1), 10);
    } else if (val.length === 4) {
      h = parseInt(val.slice(0, 2), 10);
      m = parseInt(val.slice(2), 10);
    }
    if (h >= 0 && h <= 24 && m >= 0 && m < 60) {
      if (h === 24) h = 0;
      return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`;
    }
  }

  const ampmMatch = s.match(/^(\d{1,2})(?::(\d{2}))?(am|pm|a|p)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
    const ap = ampmMatch[3].toLowerCase();
    if (ap.startsWith('p') && h < 12) h += 12;
    if (ap.startsWith('a') && h === 12) h = 0;
    if (h >= 0 && h < 24 && m >= 0 && m < 60) {
      return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`;
    }
  }

  return raw;
}

export function parseMilitaryToMinutes(timeStr: string): number | null {
  if (!timeStr || !timeStr.trim()) return null;
  const norm = normalizeMilitaryTime(timeStr);
  const match = norm.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  return h * 60 + m;
}

export function calculateShiftMinutes(inStr: string, outStr: string): number {
  const inMin = parseMilitaryToMinutes(inStr);
  const outMin = parseMilitaryToMinutes(outStr);
  if (inMin === null || outMin === null) return 0;
  if (outMin >= inMin) {
    return outMin - inMin;
  }
  return (outMin + 24 * 60) - inMin;
}

export function calculateDayPunchMinutes(day: Pick<TimeCardDayPunch, 'in1' | 'out1' | 'in2' | 'out2'>): number {
  return calculateShiftMinutes(day.in1, day.out1) + calculateShiftMinutes(day.in2, day.out2);
}

export function formatMinutesToHoursMins(totalMinutes: number): string {
  if (totalMinutes === 0) return '0h 00m';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${minutes < 10 ? '0' : ''}${minutes}m`;
}

export function buildEmptyWeekDays(weekStartDate: string): TimeCardDayPunch[] {
  return DAY_NAMES.map((dayName, idx) => ({
    date: shiftIsoDate(weekStartDate, idx),
    dayName,
    in1: '',
    out1: '',
    in2: '',
    out2: '',
  }));
}

export function createBlankTimeCard(anyDateInWeek: string, techName: string): TechTimeCardEntry {
  const period = getWedTueWeekPeriodForDate(anyDateInWeek);
  return {
    id: makeTimeCardId(period.startDate, techName),
    weekStartDate: period.startDate,
    weekEndDate: period.endDate,
    weekLabel: period.label,
    techName: techName.trim(),
    days: buildEmptyWeekDays(period.startDate),
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeTimeCardEntry(raw: Partial<TechTimeCardEntry>): TechTimeCardEntry | null {
  if (!raw || !raw.techName || !raw.weekStartDate) return null;
  const period = getWedTueWeekPeriodForDate(raw.weekStartDate);
  const templateDays = buildEmptyWeekDays(period.startDate);
  const rawDays = Array.isArray(raw.days) ? raw.days : [];

  const days = templateDays.map((tpl, idx) => {
    const match = rawDays.find(d => d && d.date === tpl.date) || rawDays[idx];
    return {
      date: tpl.date,
      dayName: tpl.dayName,
      in1: typeof match?.in1 === 'string' ? match.in1 : '',
      out1: typeof match?.out1 === 'string' ? match.out1 : '',
      in2: typeof match?.in2 === 'string' ? match.in2 : '',
      out2: typeof match?.out2 === 'string' ? match.out2 : '',
    };
  });

  const normalized: TechTimeCardEntry = {
    id: makeTimeCardId(period.startDate, raw.techName),
    weekStartDate: period.startDate,
    weekEndDate: period.endDate,
    weekLabel: raw.weekLabel || period.label,
    techName: raw.techName.trim(),
    days,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
  if (raw.isLocked) {
    normalized.isLocked = true;
    if (typeof raw.lockedAt === 'string' && raw.lockedAt) normalized.lockedAt = raw.lockedAt;
    if (typeof raw.lockedBy === 'string' && raw.lockedBy) normalized.lockedBy = raw.lockedBy;
  }
  return normalized;
}

export function loadTechTimeCardsFromLocal(): TechTimeCardEntry[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_TECH_TIME_CARDS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed
          .map(item => normalizeTimeCardEntry(item))
          .filter((item): item is TechTimeCardEntry => item !== null);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveTechTimeCardsToLocal(cards: TechTimeCardEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_TECH_TIME_CARDS, JSON.stringify(cards));
  } catch {
    // ignore
  }
}

export function loadLockedTimeCardWeeksFromLocal(): string[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_LOCKED_TIME_CARD_WEEKS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.filter((w): w is string => typeof w === 'string' && w.trim().length > 0)));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveLockedTimeCardWeeksToLocal(weeks: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_LOCKED_TIME_CARD_WEEKS, JSON.stringify(Array.from(new Set(weeks))));
  } catch {
    // ignore
  }
}

/**
 * Computes summed worked hours across all technicians for every calendar date present in time cards.
 */
export function computeDailyTimeCardAggregates(
  cards: TechTimeCardEntry[]
): Record<string, DailyTimeCardAggregate> {
  const byDate: Record<string, {
    date: string;
    totalMinutes: number;
    techMap: Map<string, { techName: string; minutes: number }>;
  }> = {};

  (cards || []).forEach(card => {
    if (!card || !Array.isArray(card.days)) return;
    card.days.forEach(day => {
      if (!day || !day.date) return;
      const mins = calculateDayPunchMinutes(day);
      if (mins <= 0) return;

      if (!byDate[day.date]) {
        byDate[day.date] = {
          date: day.date,
          totalMinutes: 0,
          techMap: new Map(),
        };
      }

      const bucket = byDate[day.date];
      bucket.totalMinutes += mins;

      const techKey = normalizeTechKey(card.techName);
      const existingTech = bucket.techMap.get(techKey);
      if (existingTech) {
        existingTech.minutes += mins;
      } else {
        bucket.techMap.set(techKey, {
          techName: card.techName,
          minutes: mins,
        });
      }
    });
  });

  const result: Record<string, DailyTimeCardAggregate> = {};
  Object.keys(byDate).forEach(date => {
    const entry = byDate[date];
    const techBreakdown = Array.from(entry.techMap.values())
      .map(t => ({
        techName: t.techName,
        minutes: t.minutes,
        hours: Number((t.minutes / 60).toFixed(2)),
      }))
      .sort((a, b) => a.techName.localeCompare(b.techName));

    result[date] = {
      date,
      totalMinutes: entry.totalMinutes,
      totalHours: Number((entry.totalMinutes / 60).toFixed(2)),
      techBreakdown,
    };
  });

  return result;
}

const NICKNAME_MAP: Record<string, string[]> = {
  donnie: ['donald'],
  donald: ['donnie'],
  matt: ['matthew'],
  matthew: ['matt'],
  dan: ['daniel', 'dane'],
  mike: ['michael'],
  chris: ['christopher'],
  bill: ['william'],
  will: ['william'],
  bob: ['robert'],
  rob: ['robert'],
  jim: ['james'],
  joe: ['joseph'],
  tom: ['thomas'],
  dave: ['david'],
  steve: ['steven', 'stephen'],
  tony: ['anthony'],
  ben: ['benjamin'],
  sam: ['samuel'],
  alex: ['alexander'],
  josh: ['joshua'],
  zach: ['zachary'],
};

const SHORT_LOGIN_ALIASES = new Set([
  'branson',
  'donnie',
  'ronnie',
  'jacob',
  'jesse',
  'matt',
  'montana',
  'greg',
  'amy',
  'sammy',
]);

function isDuplicateOfExistingTech(candidateName: string, existingKeys: string[]): boolean {
  const clean = normalizeTechKey(candidateName);
  if (!clean) return true;
  if (existingKeys.includes(clean)) return true;

  const candidateFirst = clean.split(' ')[0];
  if (SHORT_LOGIN_ALIASES.has(clean)) return true;

  for (const existing of existingKeys) {
    const existingFirst = existing.split(' ')[0];
    // Same first name (e.g. "BRANSON" vs "BRANSON ONEAL", "Jacob" vs "JACOB MOONEY")
    if (candidateFirst === existingFirst) return true;
    // Known nickname match against existing first name (e.g. "Donnie" vs "DONALD INGRAM", "Matt" vs "MATTHEW JOHNSON")
    const alts = NICKNAME_MAP[candidateFirst] || [];
    if (alts.includes(existingFirst)) return true;
  }
  return false;
}

/**
 * Builds the deduplicated list of technicians from the active Profitability Ledger roster,
 * custom Time Card techs, any techs already stored on time cards, and non-duplicate Staff Technicians.
 */
export function buildTimeCardTechnicianRoster(
  users: User[],
  existingCards: TechTimeCardEntry[],
  customTechNames: string[] = [],
  ledgerTechNames?: string[]
): string[] {
  const seen = new Map<string, string>();
  let hasLedgerRoster = false;

  const addName = (rawName: string) => {
    const clean = (rawName || '').trim();
    if (!clean) return;
    const key = normalizeTechKey(clean);
    if (key.includes('dane griffin')) return;
    if (!seen.has(key)) {
      seen.set(key, clean);
    }
  };

  // 1. Live or cached Profitability Ledger active roster (primary authoritative full names)
  if (Array.isArray(ledgerTechNames) && ledgerTechNames.length > 0) {
    ledgerTechNames.forEach(name => {
      if (name) {
        addName(name);
        hasLedgerRoster = true;
      }
    });
  } else {
    try {
      const ledgerRaw = localStorage.getItem('dealership_employee_profitability_weeks_v5_techs_only');
      if (ledgerRaw) {
        const weeks = JSON.parse(ledgerRaw);
        if (Array.isArray(weeks) && weeks[0] && Array.isArray(weeks[0].rows) && weeks[0].rows.length > 0) {
          weeks[0].rows.forEach((r: { name?: string }) => {
            if (r?.name) {
              addName(r.name);
              hasLedgerRoster = true;
            }
          });
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. Fallback/baseline manual technicians if no ledger roster loaded
  if (!hasLedgerRoster && seen.size === 0) {
    INITIAL_MANUAL_TECHNICIANS.forEach(t => addName(t.name));
  }

  // 3. Custom technicians added directly inside Time Card Calculator
  customTechNames.forEach(addName);

  // 4. Any technicians who already have saved time cards
  (existingCards || []).forEach(c => addName(c.techName));

  // 5. Active Technician users from Staff Management ONLY if they aren't short/nickname duplicates of existing techs
  const existingKeys = Array.from(seen.keys());
  (users || []).forEach(u => {
    if (u.role === 'TECHNICIAN' && !u.isDeactivated) {
      if (!isDuplicateOfExistingTech(u.name, existingKeys)) {
        addName(u.name);
        existingKeys.push(normalizeTechKey(u.name));
      }
    }
  });

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export interface TechWeeklyHoursInfo {
  hours: number;
  techName: string;
  hasAnyPunch: boolean;
}

/**
 * Calculates total worked hours (decimal, rounded to 2 decimals) for a single technician's Time Card.
 */
export function computeCardWeeklyHours(card: TechTimeCardEntry): number {
  if (!card || !Array.isArray(card.days)) return 0;
  const totalMinutes = card.days.reduce((sum, d) => sum + calculateDayPunchMinutes(d), 0);
  return Number((totalMinutes / 60).toFixed(2));
}

/**
 * Builds a lookup map of weekly worked hours keyed by:
 *   weekStartDate (Wed YYYY-MM-DD) -> normalizedTechKey -> TechWeeklyHoursInfo
 */
export function computeTechWeeklyHoursByWeek(
  cards: TechTimeCardEntry[]
): Map<string, Map<string, TechWeeklyHoursInfo>> {
  const byWeek = new Map<string, Map<string, TechWeeklyHoursInfo>>();

  (cards || []).forEach(card => {
    if (!card || !card.techName || !card.weekStartDate) return;
    const weekStart = getWedTueWeekPeriodForDate(card.weekStartDate).startDate;
    const techKey = normalizeTechKey(card.techName);
    if (!techKey) return;

    const hours = computeCardWeeklyHours(card);
    const hasAnyPunch = Array.isArray(card.days)
      ? card.days.some(d => Boolean((d.in1 || d.out1 || d.in2 || d.out2 || '').trim()))
      : false;

    let weekMap = byWeek.get(weekStart);
    if (!weekMap) {
      weekMap = new Map<string, TechWeeklyHoursInfo>();
      byWeek.set(weekStart, weekMap);
    }

    const existing = weekMap.get(techKey);
    if (existing) {
      weekMap.set(techKey, {
        hours: Number((existing.hours + hours).toFixed(2)),
        techName: existing.techName,
        hasAnyPunch: existing.hasAnyPunch || hasAnyPunch,
      });
    } else {
      weekMap.set(techKey, {
        hours,
        techName: card.techName.trim(),
        hasAnyPunch,
      });
    }
  });

  return byWeek;
}

/**
 * Applies saved Tech Time Card weekly hours to matching technician rows in ProfitabilityWeek[].
 * Matches by Wed–Tue weekStartDate and normalized technician name.
 */
export function applyTimeCardActualHoursToWeeks(
  weeks: ProfitabilityWeek[],
  cards: TechTimeCardEntry[],
  options?: {
    onlyWeekId?: string;
    forceWeekStart?: string;
    onlyTechKey?: string;
    includeZeroWhenCardPresent?: boolean;
    skipLockedWeeks?: boolean;
  }
): {
  weeks: ProfitabilityWeek[];
  updatedRowsCount: number;
  matchedRowsCount: number;
  updatedWeekIds: string[];
} {
  if (!Array.isArray(weeks) || weeks.length === 0) {
    return { weeks: weeks || [], updatedRowsCount: 0, matchedRowsCount: 0, updatedWeekIds: [] };
  }

  const hoursByWeek = computeTechWeeklyHoursByWeek(cards);
  const skipLocked = options?.skipLockedWeeks !== false;
  let updatedRowsCount = 0;
  let matchedRowsCount = 0;
  const updatedWeekIds: string[] = [];

  const nextWeeks = weeks.map(w => {
    if (!w) return w;
    if (options?.onlyWeekId && w.id !== options.onlyWeekId) return w;
    if (skipLocked && w.isLocked) return w;

    const weekStart =
      (w.weekStartDate && w.weekStartDate.trim()) ||
      getWedTueWeekPeriodForDate(w.weekEndingDate).startDate;

    if (options?.forceWeekStart && weekStart !== options.forceWeekStart) return w;

    const weekMap = hoursByWeek.get(weekStart);
    if (!weekMap || weekMap.size === 0) return w;

    let weekChanged = false;
    const nextRows = (w.rows || []).map(row => {
      const rowKey = normalizeTechKey(row.name);
      if (!rowKey) return row;
      if (options?.onlyTechKey && rowKey !== options.onlyTechKey) return row;

      const tcInfo = weekMap.get(rowKey);
      if (!tcInfo) return row;

      matchedRowsCount += 1;
      const shouldApply = tcInfo.hours > 0 || options?.includeZeroWhenCardPresent === true;
      if (!shouldApply) return row;

      const currentActual = Number(row.actualHours) || 0;
      if (Math.abs(currentActual - tcInfo.hours) > 0.005) {
        weekChanged = true;
        updatedRowsCount += 1;
        return {
          ...row,
          actualHours: tcInfo.hours,
        };
      }
      return row;
    });

    if (!weekChanged) return w;

    updatedWeekIds.push(w.id);
    return {
      ...w,
      updatedAt: new Date().toISOString(),
      rows: nextRows,
    };
  });

  return {
    weeks: nextWeeks,
    updatedRowsCount,
    matchedRowsCount,
    updatedWeekIds,
  };
}

