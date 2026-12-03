import { 
  EmployeePayType,
  EmployeeProfitabilityRow, 
  ComputedEmployeeRow, 
  ProfitabilityWeek, 
  WeekSummaryTotals, 
  RunningTotalsAccumulator 
} from '../types/employeeProfitability';

/**
 * Computes individual employee row figures given pay type and user-entered sales & profit
 */
export function computeEmployeeRow(
  row: EmployeeProfitabilityRow, 
  arg2?: number,
  arg3?: number
): ComputedEmployeeRow {
  const actualHours = Number(row.actualHours) || 0;
  const flaggedHours = Number(row.flaggedHours) || 0;
  const holidayPtoHours = Math.max(0, Number(row.holidayPtoHours) || 0);
  const payRate = Number(row.payRate) || 0;
  const overtimeMult = Number(row.overtimeMultiplier ?? 1.5) || 1.5;
  const partsSales = Number(row.partsSales) || 0;

  // Determine burden %
  let defaultBurdenPct = 10;
  if (typeof arg3 === 'number') {
    defaultBurdenPct = arg3;
  } else if (typeof arg2 === 'number') {
    defaultBurdenPct = arg2 <= 50 ? arg2 : 10;
  }

  // 1. Efficiency Percentage = (Flagged Hours / Actual Worked Hours) * 100
  //    Paid Holiday / PTO hours are strictly excluded so holidays never hurt Shop Efficiency.
  const efficiencyPct = actualHours > 0 ? (flaggedHours / actualHours) * 100 : 0;

  // 2. Worked Pay + Straight-Time Holiday/PTO Pay (never triggers 1.5x overtime):
  // - FLAT_RATE: (Flagged Hours * Pay Rate) + (Holiday/PTO Hours * Pay Rate)
  // - HOURLY: (Actual Worked Hours * Pay Rate w/ OT > 40 worked hrs) + (Holiday/PTO Hours * Pay Rate)
  // - HOURLY_PLUS_FLAG: (Actual Worked Hours * Base Rate w/ OT > 40) + (Flagged Hours * Flag Rate) + (Holiday/PTO Hours * Base Rate)
  // - SALARY: Fixed Pay Rate per week (weekly salary already includes paid holidays/PTO)
  let workedPay = 0;
  if (row.payType === 'FLAT_RATE') {
    workedPay = flaggedHours * payRate;
  } else if (row.payType === 'HOURLY') {
    if (actualHours <= 40 || overtimeMult <= 1.0) {
      workedPay = actualHours * payRate;
    } else {
      const regularHours = 40;
      const otHours = actualHours - 40;
      workedPay = (regularHours * payRate) + (otHours * payRate * overtimeMult);
    }
  } else if (row.payType === 'SALARY') {
    workedPay = payRate;
  } else if (row.payType === 'HOURLY_PLUS_FLAG') {
    // Hourly attendance pay + Flag production bonus pay
    let hourlyBasePay = 0;
    if (actualHours <= 40 || overtimeMult <= 1.0) {
      hourlyBasePay = actualHours * payRate;
    } else {
      const regularHours = 40;
      const otHours = actualHours - 40;
      hourlyBasePay = (regularHours * payRate) + (otHours * payRate * overtimeMult);
    }
    const flagRate = Number(row.flagRate) || 0;
    const flagPay = flaggedHours * flagRate;
    workedPay = hourlyBasePay + flagPay;
  } else if (row.payType === 'GUARANTEE_PLUS_FLAG') {
    // Weekly Guarantee up to guaranteeHours (Flagged or Actual, default Flagged), then flagRate $/hr for every hour over guaranteeHours.
    // Holiday/PTO hours do NOT count toward hitting the guarantee threshold.
    const guaranteeHours = Math.max(0, Number(row.guaranteeHours) || 0);
    const basisHours = row.guaranteeBasis === 'ACTUAL' ? actualHours : flaggedHours;
    const overHours = Math.max(0, basisHours - guaranteeHours);
    const overRate = Number(row.flagRate) || 0;
    workedPay = payRate + (overHours * overRate);
  }

  let holidayHourlyRate = payRate;
  if (row.payType === 'SALARY') {
    holidayHourlyRate = 0;
  } else if (row.payType === 'GUARANTEE_PLUS_FLAG') {
    const guaranteeHours = Math.max(0, Number(row.guaranteeHours) || 0);
    holidayHourlyRate = guaranteeHours > 0 ? payRate / guaranteeHours : (Number(row.flagRate) || 0);
  }
  const holidayPtoPay = holidayPtoHours * holidayHourlyRate;
  const totalPay = workedPay + holidayPtoPay;

  // 3. Labor Sales: Direct user input (with fallback if opening older saved data)
  let laborSales = Number(row.laborSales);
  if (isNaN(laborSales) || row.laborSales === undefined || row.laborSales === null) {
    if (row.billedLaborRate && flaggedHours > 0) {
      laborSales = flaggedHours * row.billedLaborRate;
    } else {
      laborSales = 0;
    }
  }

  const laborRevenue = laborSales;
  const totalRevenue = laborSales + partsSales;

  // 4. Gross Profit ($): Labor Sales minus Total Pay
  const grossProfit = laborSales - totalPay;

  // Gross Profit % = (Gross Profit / Labor Sales) * 100
  const grossProfitPct = laborSales > 0 ? (grossProfit / laborSales) * 100 : 0;

  // 5. Net Profit ($): defaults to grossProfit
  let netProfit: number;
  if (row.manualNetProfit !== undefined && row.manualNetProfit !== null && !isNaN(Number(row.manualNetProfit))) {
    netProfit = Number(row.manualNetProfit);
  } else {
    netProfit = grossProfit;
  }
  const calculatedBurden = 0;

  const netProfitPct = laborSales > 0 ? (netProfit / laborSales) * 100 : 0;

  // Effective cost and revenue per attendance hour
  const effectiveCostPerHour = actualHours > 0 ? totalPay / actualHours : 0;
  const effectiveRevenuePerHour = actualHours > 0 ? totalRevenue / actualHours : 0;

  // 6. Effective Labor Rate ($/Billed Hr) = Labor Sales / Flagged Hours
  const effectiveLaborRate = flaggedHours > 0 ? laborSales / flaggedHours : 0;

  return {
    ...row,
    actualHours,
    flaggedHours,
    holidayPtoHours,
    holidayPtoPay,
    payRate,
    laborSales,
    grossProfit,
    efficiencyPct,
    totalPay,
    laborRevenue,
    totalRevenue,
    grossProfitPct,
    calculatedBurden,
    netProfit,
    netProfitPct,
    effectiveCostPerHour,
    effectiveRevenuePerHour,
    effectiveLaborRate,
  };
}

/**
 * Computes summary totals for an entire weekly sheet
 */
export function computeWeekSummary(week: ProfitabilityWeek): WeekSummaryTotals {
  const computedRows = (week.rows || []).map(r => 
    computeEmployeeRow(r, week.defaultBurdenPct)
  );

  let totalActualHours = 0;
  let totalFlaggedHours = 0;
  let totalHolidayPtoHours = 0;
  let totalHolidayPtoPay = 0;
  let totalPayroll = 0;
  let totalRevenue = 0;
  let totalGrossProfit = 0;
  let totalBurden = 0;
  let totalNetProfit = 0;

  computedRows.forEach(r => {
    totalActualHours += r.actualHours;
    totalFlaggedHours += r.flaggedHours;
    totalHolidayPtoHours += r.holidayPtoHours;
    totalHolidayPtoPay += r.holidayPtoPay;
    totalPayroll += r.totalPay;
    totalRevenue += r.totalRevenue;
    totalGrossProfit += r.grossProfit;
    totalBurden += r.calculatedBurden;
    totalNetProfit += r.netProfit;
  });

  const overallEfficiencyPct = totalActualHours > 0 
    ? (totalFlaggedHours / totalActualHours) * 100 
    : 0;

  const overallGrossProfitPct = totalRevenue > 0 
    ? (totalGrossProfit / totalRevenue) * 100 
    : 0;

  const overallNetProfitPct = totalRevenue > 0 
    ? (totalNetProfit / totalRevenue) * 100 
    : 0;

  const avgPayRate = computedRows.length > 0 
    ? totalPayroll / (totalActualHours || 1) 
    : 0;

  const avgRevenuePerHour = totalActualHours > 0 
    ? totalRevenue / totalActualHours 
    : 0;

  const avgEffectiveLaborRate = totalFlaggedHours > 0 
    ? totalRevenue / totalFlaggedHours 
    : 0;

  return {
    weekId: week.id,
    weekStartDate: week.weekStartDate,
    weekEndingDate: week.weekEndingDate,
    weekLabel: week.weekLabel,
    employeeCount: computedRows.length,
    totalActualHours,
    totalFlaggedHours,
    totalHolidayPtoHours,
    totalHolidayPtoPay,
    overallEfficiencyPct,
    totalPayroll,
    totalRevenue,
    totalGrossProfit,
    overallGrossProfitPct,
    totalBurden,
    totalNetProfit,
    overallNetProfitPct,
    avgPayRate,
    avgRevenuePerHour,
    avgEffectiveLaborRate,
  };
}

/**
 * Computes running cumulative totals across all weeks in ledger
 */
export function computeRunningTotals(weeks: ProfitabilityWeek[]): RunningTotalsAccumulator {
  const summaries = weeks.map(computeWeekSummary);

  let totalActualHours = 0;
  let totalFlaggedHours = 0;
  let totalHolidayPtoHours = 0;
  let totalHolidayPtoPay = 0;
  let totalPayroll = 0;
  let totalRevenue = 0;
  let totalGrossProfit = 0;
  let totalBurden = 0;
  let totalNetProfit = 0;

  summaries.forEach(s => {
    totalActualHours += s.totalActualHours;
    totalFlaggedHours += s.totalFlaggedHours;
    totalHolidayPtoHours += s.totalHolidayPtoHours;
    totalHolidayPtoPay += s.totalHolidayPtoPay;
    totalPayroll += s.totalPayroll;
    totalRevenue += s.totalRevenue;
    totalGrossProfit += s.totalGrossProfit;
    totalBurden += s.totalBurden;
    totalNetProfit += s.totalNetProfit;
  });

  const totalWeeksCount = weeks.length;
  const cumulativeEfficiencyPct = totalActualHours > 0 
    ? (totalFlaggedHours / totalActualHours) * 100 
    : 0;

  const cumulativeGrossProfitPct = totalRevenue > 0 
    ? (totalGrossProfit / totalRevenue) * 100 
    : 0;

  const cumulativeNetProfitPct = totalRevenue > 0 
    ? (totalNetProfit / totalRevenue) * 100 
    : 0;

  const avgWeeklyRevenue = totalWeeksCount > 0 ? totalRevenue / totalWeeksCount : 0;
  const avgWeeklyGrossProfit = totalWeeksCount > 0 ? totalGrossProfit / totalWeeksCount : 0;
  const avgWeeklyNetProfit = totalWeeksCount > 0 ? totalNetProfit / totalWeeksCount : 0;

  return {
    totalWeeksCount,
    totalActualHours,
    totalFlaggedHours,
    totalHolidayPtoHours,
    totalHolidayPtoPay,
    cumulativeEfficiencyPct,
    totalPayroll,
    totalRevenue,
    totalGrossProfit,
    cumulativeGrossProfitPct,
    totalBurden,
    totalNetProfit,
    cumulativeNetProfitPct,
    avgWeeklyRevenue,
    avgWeeklyGrossProfit,
    avgWeeklyNetProfit,
  };
}

export interface EmployeeCumulativeRecord {
  employeeName: string;
  role: string;
  payType: string;
  weeksAppeared: number;
  totalActualHours: number;
  totalFlaggedHours: number;
  totalHolidayPtoHours: number;
  totalHolidayPtoPay: number;
  avgEfficiencyPct: number;
  totalPay: number;
  totalRevenue: number;
  totalGrossProfit: number;
  grossProfitPct: number;
  totalNetProfit: number;
  netProfitPct: number;
}

/**
 * Computes running cumulative totals grouped per employee across all recorded weeks
 */
export function computeEmployeeRunningTotals(weeks: ProfitabilityWeek[]): EmployeeCumulativeRecord[] {
  const map = new Map<string, {
    name: string;
    role: string;
    payType: string;
    weeksAppeared: number;
    actualHours: number;
    flaggedHours: number;
    holidayPtoHours: number;
    holidayPtoPay: number;
    totalPay: number;
    totalRevenue: number;
    totalGrossProfit: number;
    totalNetProfit: number;
  }>();

  weeks.forEach(w => {
    w.rows.forEach(r => {
      const computed = computeEmployeeRow(r, w.defaultBurdenPct);
      const key = (computed.name || 'Unnamed').trim().toLowerCase();
      if (!key) return;

      const existing = map.get(key);
      if (existing) {
        existing.weeksAppeared += 1;
        existing.actualHours += computed.actualHours;
        existing.flaggedHours += computed.flaggedHours;
        existing.holidayPtoHours += computed.holidayPtoHours;
        existing.holidayPtoPay += computed.holidayPtoPay;
        existing.totalPay += computed.totalPay;
        existing.totalRevenue += computed.totalRevenue;
        existing.totalGrossProfit += computed.grossProfit;
        existing.totalNetProfit += computed.netProfit;
      } else {
        map.set(key, {
          name: computed.name || 'Unnamed',
          role: computed.role || '',
          payType: computed.payType,
          weeksAppeared: 1,
          actualHours: computed.actualHours,
          flaggedHours: computed.flaggedHours,
          holidayPtoHours: computed.holidayPtoHours,
          holidayPtoPay: computed.holidayPtoPay,
          totalPay: computed.totalPay,
          totalRevenue: computed.totalRevenue,
          totalGrossProfit: computed.grossProfit,
          totalNetProfit: computed.netProfit,
        });
      }
    });
  });

  const list: EmployeeCumulativeRecord[] = [];
  map.forEach(item => {
    const avgEfficiencyPct = item.actualHours > 0 ? (item.flaggedHours / item.actualHours) * 100 : 0;
    const grossProfitPct = item.totalRevenue > 0 ? (item.totalGrossProfit / item.totalRevenue) * 100 : 0;
    const netProfitPct = item.totalRevenue > 0 ? (item.totalNetProfit / item.totalRevenue) * 100 : 0;

    list.push({
      employeeName: item.name,
      role: item.role,
      payType: item.payType,
      weeksAppeared: item.weeksAppeared,
      totalActualHours: item.actualHours,
      totalFlaggedHours: item.flaggedHours,
      totalHolidayPtoHours: item.holidayPtoHours,
      totalHolidayPtoPay: item.holidayPtoPay,
      avgEfficiencyPct,
      totalPay: item.totalPay,
      totalRevenue: item.totalRevenue,
      totalGrossProfit: item.totalGrossProfit,
      grossProfitPct,
      totalNetProfit: item.totalNetProfit,
      netProfitPct,
    });
  });

  return list.sort((a, b) => b.totalGrossProfit - a.totalGrossProfit);
}

/**
 * Generates downloadable CSV content of a weekly sheet or comparison table
 */
export function exportWeekToCSV(week: ProfitabilityWeek): string {
  const computedRows = week.rows.map(r => computeEmployeeRow(r, week.defaultBurdenPct));
  const summary = computeWeekSummary(week);

  const headers = [
    'Employee Name',
    'Pay Type',
    'Actual Clock Hours',
    'Flagged / Billed Hours',
    'Holiday / PTO Hours',
    'Efficiency %',
    'Rate of Pay ($)',
    'Holiday / PTO Pay ($)',
    'Total Pay ($)',
    'Labor Sales ($)',
    'Effective Labor Rate ($/Billed Hr)',
    'Gross Profit ($)',
    'Gross Profit %',
    'Effective Cost/Hr ($)',
    'Effective Rev/Hr ($)'
  ];

  const lines: string[] = [];
  lines.push(`"Employee Profitability Ledger - ${week.weekLabel}"`);
  lines.push(`"Payroll Cycle: Wednesday to Tuesday | Ending: ${week.weekEndingDate}"`);
  lines.push('');
  lines.push(headers.map(h => `"${h}"`).join(','));

  computedRows.forEach(r => {
    const payTypeStr =
      r.payType === 'HOURLY_PLUS_FLAG'
        ? 'HR+FLAG'
        : r.payType === 'GUARANTEE_PLUS_FLAG'
        ? 'GUAR+FLAG'
        : r.payType;
    const rateStr =
      r.payType === 'HOURLY_PLUS_FLAG'
        ? `$${r.payRate.toFixed(2)}/hr + $${(r.flagRate || 0).toFixed(2)}/flag`
        : r.payType === 'GUARANTEE_PLUS_FLAG'
        ? `$${r.payRate.toFixed(2)} guar (${Number(r.guaranteeHours) || 0}h ${r.guaranteeBasis === 'ACTUAL' ? 'act' : 'flag'}) + $${(r.flagRate || 0).toFixed(2)}/hr over`
        : `$${r.payRate.toFixed(2)}`;

    const rowData = [
      r.name,
      payTypeStr,
      r.actualHours.toFixed(1),
      r.flaggedHours.toFixed(1),
      r.holidayPtoHours.toFixed(1),
      `${r.efficiencyPct.toFixed(1)}%`,
      rateStr,
      `$${r.holidayPtoPay.toFixed(2)}`,
      `$${r.totalPay.toFixed(2)}`,
      `$${r.laborSales.toFixed(2)}`,
      `$${r.effectiveLaborRate.toFixed(2)}/hr`,
      `$${r.grossProfit.toFixed(2)}`,
      `${r.grossProfitPct.toFixed(1)}%`,
      `$${r.effectiveCostPerHour.toFixed(2)}`,
      `$${r.effectiveRevenuePerHour.toFixed(2)}`
    ];
    lines.push(rowData.map(v => `"${v}"`).join(','));
  });

  lines.push('');
  lines.push([
    '"WEEK TOTALS / SUMMARY"',
    `"${computedRows.length} Employees"`,
    `"${summary.totalActualHours.toFixed(1)}"`,
    `"${summary.totalFlaggedHours.toFixed(1)}"`,
    `"${summary.totalHolidayPtoHours.toFixed(1)}"`,
    `"${summary.overallEfficiencyPct.toFixed(1)}%"`,
    '""',
    `"$${summary.totalHolidayPtoPay.toFixed(2)}"`,
    `"$${summary.totalPayroll.toFixed(2)}"`,
    `"$${summary.totalRevenue.toFixed(2)}"`,
    `"$${summary.avgEffectiveLaborRate.toFixed(2)}/hr"`,
    `"$${summary.totalGrossProfit.toFixed(2)}"`,
    `"${summary.overallGrossProfitPct.toFixed(1)}%"`,
    '""',
    `"$${summary.avgRevenuePerHour.toFixed(2)}"`
  ].join(','));

  return lines.join('\r\n');
}

/**
 * Calculates the next Wednesday to Tuesday pay period after a given reference date (or current date).
 */
export function getNextWednesdayTuesdayPayPeriod(referenceDateStr?: string): {
  startDate: string;
  endDate: string;
  label: string;
} {
  const formatIso = (d: Date) => {
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const dy = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  };

  if (referenceDateStr) {
    const parts = referenceDateStr.split('-').map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      // Reference is previous week ending date (Tuesday). Next starts Wednesday (+1 day)
      const prevEnd = new Date(parts[0], parts[1] - 1, parts[2]);
      const nextStart = new Date(prevEnd);
      nextStart.setDate(prevEnd.getDate() + 1);
      const nextEnd = new Date(nextStart);
      nextEnd.setDate(nextStart.getDate() + 6);

      const startMonth = nextStart.toLocaleDateString('en-US', { month: 'short' });
      const endMonth = nextEnd.toLocaleDateString('en-US', { month: 'short' });
      const year = nextEnd.getFullYear();
      const label = startMonth === endMonth 
        ? `Pay Period: ${startMonth} ${nextStart.getDate()} - ${nextEnd.getDate()}, ${year}`
        : `Pay Period: ${startMonth} ${nextStart.getDate()} - ${endMonth} ${nextEnd.getDate()}, ${year}`;

      return {
        startDate: formatIso(nextStart),
        endDate: formatIso(nextEnd),
        label
      };
    }
  }

  // Calculate Wednesday through Tuesday period enclosing today
  const now = new Date();
  const day = now.getDay(); // 0: Sun, 1: Mon, 2: Tue, 3: Wed, 4: Thu, 5: Fri, 6: Sat
  const diffToWed = (day - 3 + 7) % 7;
  const start = new Date(now);
  start.setDate(now.getDate() - diffToWed);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);

  const startMonth = start.toLocaleDateString('en-US', { month: 'short' });
  const endMonth = end.toLocaleDateString('en-US', { month: 'short' });
  const year = end.getFullYear();
  const label = startMonth === endMonth 
    ? `Pay Period: ${startMonth} ${start.getDate()} - ${end.getDate()}, ${year}`
    : `Pay Period: ${startMonth} ${start.getDate()} - ${endMonth} ${end.getDate()}, ${year}`;

  return {
    startDate: formatIso(start),
    endDate: formatIso(end),
    label
  };
}

import { User } from '../types';

/**
 * Helper to strip any legacy sample employee rows from weeks data
 */
/**
 * Helper to strip any legacy sample employee rows or auto-synced shop roster items from weeks data
 */
const UNWANTED_NON_TECH_NAMES = [
  'marcus vance',
  'jake reynolds',
  'bobby henderson',
  'tyler watson',
  'cody miller',
  'sarah jenkins',
  'amy',
  'sammy',
  'greg - manager',
  'greg - parts',
  'shelby graves',
  'donnie',
  'ronnie',
  'matt',
  'branson',
  'jacob',
  'jesse',
  'montana',
  'greg'
];

export const INITIAL_MANUAL_TECHNICIANS: EmployeeProfitabilityRow[] = [
  { id: 'tech_branson_oneal', name: 'BRANSON ONEAL', role: 'Technician', payType: 'FLAT_RATE', actualHours: 0, flaggedHours: 0, payRate: 30, overtimeMultiplier: 1.5, laborSales: 0, grossProfit: 0, burdenType: 'PERCENT', burdenValue: 10, notes: '' },
  { id: 'tech_dane_griffin', name: 'DANE GRIFFIN', role: 'Technician', payType: 'FLAT_RATE', actualHours: 0, flaggedHours: 0, payRate: 30, overtimeMultiplier: 1.5, laborSales: 0, grossProfit: 0, burdenType: 'PERCENT', burdenValue: 10, notes: '' },
  { id: 'tech_donald_ingram', name: 'DONALD INGRAM', role: 'Technician', payType: 'FLAT_RATE', actualHours: 0, flaggedHours: 0, payRate: 30, overtimeMultiplier: 1.5, laborSales: 0, grossProfit: 0, burdenType: 'PERCENT', burdenValue: 10, notes: '' },
  { id: 'tech_jacob_mooney', name: 'JACOB MOONEY', role: 'Technician', payType: 'FLAT_RATE', actualHours: 0, flaggedHours: 0, payRate: 30, overtimeMultiplier: 1.5, laborSales: 0, grossProfit: 0, burdenType: 'PERCENT', burdenValue: 10, notes: '' },
  { id: 'tech_jesse_allman', name: 'JESSE ALLMAN', role: 'Technician', payType: 'FLAT_RATE', actualHours: 0, flaggedHours: 0, payRate: 30, overtimeMultiplier: 1.5, laborSales: 0, grossProfit: 0, burdenType: 'PERCENT', burdenValue: 10, notes: '' },
  { id: 'tech_matthew_johnson', name: 'MATTHEW JOHNSON', role: 'Technician', payType: 'FLAT_RATE', actualHours: 0, flaggedHours: 0, payRate: 30, overtimeMultiplier: 1.5, laborSales: 0, grossProfit: 0, burdenType: 'PERCENT', burdenValue: 10, notes: '' },
  { id: 'tech_montana_ishee', name: 'MONTANA ISHEE', role: 'Technician', payType: 'FLAT_RATE', actualHours: 0, flaggedHours: 0, payRate: 30, overtimeMultiplier: 1.5, laborSales: 0, grossProfit: 0, burdenType: 'PERCENT', burdenValue: 10, notes: '' }
];

export function removeSampleEmployees(weeks: ProfitabilityWeek[]): ProfitabilityWeek[] {
  if (!Array.isArray(weeks)) return [];
  return weeks.map(w => ({
    ...w,
    rows: (w.rows || []).filter(r => {
      const cleanName = (r.name || '').trim().toLowerCase();
      return !UNWANTED_NON_TECH_NAMES.includes(cleanName);
    })
  }));
}

/**
 * Ensures that active user-added employees are synced appropriately across weeks in the ledger.
 * Excludes inactive employees (e.g. Dane Griffin) from current and future pay periods while preserving them on past historical weeks.
 */
export function ensureMasterRosterOnAllWeeks(weeksList: ProfitabilityWeek[]): ProfitabilityWeek[] {
  if (!Array.isArray(weeksList) || weeksList.length === 0) return weeksList;

  // First strip any legacy sample employees or auto-synced roster entries
  const cleanedWeeks = removeSampleEmployees(weeksList);

  const isDane = (name: string) => (name || '').trim().toLowerCase().includes('dane griffin');

  // Filter current/future weeks to exclude Dane Griffin, while keeping past weeks untouched
  const updatedWeeks = cleanedWeeks.map((w, idx) => {
    const isCurrentOrFutureWeek = idx === 0 || w.id === 'week_2026_11_10' || (w.weekStartDate && w.weekStartDate >= '2026-11-04');
    
    if (isCurrentOrFutureWeek) {
      return {
        ...w,
        rows: (w.rows || []).filter(r => !isDane(r.name))
      };
    }
    return w;
  });

  // Collect active master list from current active week (excluding inactive techs)
  const activeWeek = updatedWeeks[0];
  const activeMasterMap = new Map<string, EmployeeProfitabilityRow>();
  (activeWeek?.rows || []).forEach(r => {
    const key = (r.name || '').trim().toLowerCase();
    if (key && !activeMasterMap.has(key)) {
      activeMasterMap.set(key, r);
    }
  });

  const activeMasterList = Array.from(activeMasterMap.values());

  return updatedWeeks.map((w, idx) => {
    const isCurrentOrFutureWeek = idx === 0 || w.id === 'week_2026_11_10' || (w.weekStartDate && w.weekStartDate >= '2026-11-04');
    if (!isCurrentOrFutureWeek) {
      // Past week - keep existing rows as recorded
      return w;
    }

    const existingNames = new Set((w.rows || []).map(r => (r.name || '').trim().toLowerCase()));
    const missingEmployees: EmployeeProfitabilityRow[] = [];

    activeMasterList.forEach((m, i) => {
      const key = (m.name || '').trim().toLowerCase();
      if (!existingNames.has(key)) {
        missingEmployees.push({
          id: `emp_${w.id}_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
          name: m.name,
          role: m.role || 'Technician',
          payType: m.payType || 'FLAT_RATE',
          actualHours: 0,
          flaggedHours: 0,
          holidayPtoHours: 0,
          payRate: Number(m.payRate) || 30.0,
          ...(m.flagRate !== undefined ? { flagRate: Number(m.flagRate) || 0 } : {}),
          ...(m.guaranteeHours !== undefined ? { guaranteeHours: Number(m.guaranteeHours) || 0 } : {}),
          ...(m.guaranteeBasis ? { guaranteeBasis: m.guaranteeBasis } : {}),
          overtimeMultiplier: Number(m.overtimeMultiplier) || 1.5,
          laborSales: 0.0,
          grossProfit: 0.0,
          burdenType: m.burdenType || 'PERCENT',
          burdenValue: m.burdenValue !== undefined ? m.burdenValue : 10.0,
          notes: m.notes || ''
        });
      }
    });

    if (missingEmployees.length === 0) return w;

    return {
      ...w,
      updatedAt: new Date().toISOString(),
      rows: [...(w.rows || []), ...missingEmployees]
    };
  });
}

/**
 * Automatically rolls over an employee roster from a previous week to a new week.
 * Copies employee names, roles, pay types, pay rates, and settings, but resets sales/profit
 * for a fresh week. Once created, weeks remain completely independent.
 */
export function rolloverRosterToNewWeek(
  sourceRows: EmployeeProfitabilityRow[],
  targetWeekId: string
): EmployeeProfitabilityRow[] {
  if (!Array.isArray(sourceRows) || sourceRows.length === 0) return [];
  return sourceRows.map((r, index) => ({
    id: `emp_${targetWeekId}_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 6)}`,
    name: r.name,
    role: r.role || 'Technician',
    payType: r.payType || 'FLAT_RATE',
    actualHours: 0,
    flaggedHours: 0,
    holidayPtoHours: 0,
    payRate: Number(r.payRate) || 0,
    ...(r.flagRate !== undefined ? { flagRate: Number(r.flagRate) || 0 } : {}),
    ...(r.guaranteeHours !== undefined ? { guaranteeHours: Number(r.guaranteeHours) || 0 } : {}),
    ...(r.guaranteeBasis ? { guaranteeBasis: r.guaranteeBasis } : {}),
    overtimeMultiplier: Number(r.overtimeMultiplier) || 1.5,
    laborSales: 0.0,
    grossProfit: 0.0,
    burdenType: r.burdenType || 'PERCENT',
    burdenValue: r.burdenValue !== undefined ? r.burdenValue : 10.0,
    notes: r.notes || ''
  }));
}

/**
 * Legacy alias for backwards compatibility
 */
export function syncRosterFromSep2ToAllWeeks(
  weeksList: ProfitabilityWeek[],
  _overrideMasterRows?: EmployeeProfitabilityRow[]
): ProfitabilityWeek[] {
  return ensureMasterRosterOnAllWeeks(weeksList);
}

/**
 * Dealership Payroll Weeks:
 * Weekly payroll cycles strictly run Wednesday through Tuesday,
 * starting Wednesday, September 2, 2026.
 * Initialized with the 7 Flat-Rate Technicians tracked in the Profitability Ledger.
 */
export const DEFAULT_PROFITABILITY_WEEKS: ProfitabilityWeek[] = [
  // Week 10: Nov 4 - Nov 10, 2026 (Current Active Week)
  {
    id: 'week_2026_11_10',
    weekStartDate: '2026-11-04',
    weekEndingDate: '2026-11-10',
    weekLabel: 'Pay Period: Nov 4 - 10, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-11-04T07:00:00Z',
    updatedAt: '2026-11-04T18:00:00Z',
    isLocked: false,
    notes: 'Active weekly cycle • Wednesday to Tuesday payroll',
    rows: INITIAL_MANUAL_TECHNICIANS.filter(t => t.name !== 'DANE GRIFFIN').map((t, idx) => ({ ...t, id: `emp_w10_${idx}` }))
  },
  // Week 9: Oct 28 - Nov 3, 2026
  {
    id: 'week_2026_11_03',
    weekStartDate: '2026-10-28',
    weekEndingDate: '2026-11-03',
    weekLabel: 'Pay Period: Oct 28 - Nov 3, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-10-28T07:00:00Z',
    updatedAt: '2026-10-31T18:00:00Z',
    isLocked: true,
    notes: 'Completed weekly cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w9_${idx}` }))
  },
  // Week 8: Oct 21 - Oct 27, 2026
  {
    id: 'week_2026_10_27',
    weekStartDate: '2026-10-21',
    weekEndingDate: '2026-10-27',
    weekLabel: 'Pay Period: Oct 21 - Oct 27, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-10-21T07:00:00Z',
    updatedAt: '2026-10-27T18:00:00Z',
    isLocked: true,
    notes: 'Completed payroll cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w8_${idx}` }))
  },
  // Week 7: Oct 14 - Oct 20, 2026
  {
    id: 'week_2026_10_20',
    weekStartDate: '2026-10-14',
    weekEndingDate: '2026-10-20',
    weekLabel: 'Pay Period: Oct 14 - Oct 20, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-10-14T07:00:00Z',
    updatedAt: '2026-10-20T18:00:00Z',
    isLocked: true,
    notes: 'Completed payroll cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w7_${idx}` }))
  },
  // Week 6: Oct 7 - Oct 13, 2026
  {
    id: 'week_2026_10_13',
    weekStartDate: '2026-10-07',
    weekEndingDate: '2026-10-13',
    weekLabel: 'Pay Period: Oct 7 - Oct 13, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-10-07T07:00:00Z',
    updatedAt: '2026-10-13T18:00:00Z',
    isLocked: true,
    notes: 'Completed payroll cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w6_${idx}` }))
  },
  // Week 5: Sep 30 - Oct 6, 2026
  {
    id: 'week_2026_10_06',
    weekStartDate: '2026-09-30',
    weekEndingDate: '2026-10-06',
    weekLabel: 'Pay Period: Sep 30 - Oct 6, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-09-30T07:00:00Z',
    updatedAt: '2026-10-06T18:00:00Z',
    isLocked: true,
    notes: 'Completed payroll cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w5_${idx}` }))
  },
  // Week 4: Sep 23 - Sep 29, 2026
  {
    id: 'week_2026_09_29',
    weekStartDate: '2026-09-23',
    weekEndingDate: '2026-09-29',
    weekLabel: 'Pay Period: Sep 23 - Sep 29, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-09-23T07:00:00Z',
    updatedAt: '2026-09-29T18:00:00Z',
    isLocked: true,
    notes: 'Completed payroll cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w4_${idx}` }))
  },
  // Week 3: Sep 16 - Sep 22, 2026
  {
    id: 'week_2026_09_22',
    weekStartDate: '2026-09-16',
    weekEndingDate: '2026-09-22',
    weekLabel: 'Pay Period: Sep 16 - Sep 22, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-09-16T07:00:00Z',
    updatedAt: '2026-09-22T18:00:00Z',
    isLocked: true,
    notes: 'Completed payroll cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w3_${idx}` }))
  },
  // Week 2: Sep 9 - Sep 15, 2026
  {
    id: 'week_2026_09_15',
    weekStartDate: '2026-09-09',
    weekEndingDate: '2026-09-15',
    weekLabel: 'Pay Period: Sep 9 - Sep 15, 2026',
    defaultBurdenPct: 10.0,
    createdAt: '2026-09-09T07:00:00Z',
    updatedAt: '2026-09-15T18:00:00Z',
    isLocked: true,
    notes: 'Completed payroll cycle',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w2_${idx}` }))
  },
  // Week 1: Sep 2 - Sep 8, 2026 (Initial Starting Week)
  {
    id: 'week_2026_09_08',
    weekStartDate: '2026-09-02',
    weekEndingDate: '2026-09-08',
    weekLabel: 'Pay Period: Sep 2 - Sep 8, 2026 (Starting Week)',
    defaultBurdenPct: 10.0,
    createdAt: '2026-09-02T07:00:00Z',
    updatedAt: '2026-09-08T18:00:00Z',
    isLocked: true,
    notes: 'Payroll starting period: Wednesday, Sep 2 through Tuesday, Sep 8, 2026',
    rows: INITIAL_MANUAL_TECHNICIANS.map((t, idx) => ({ ...t, id: `emp_w1_${idx}` }))
  }
];

