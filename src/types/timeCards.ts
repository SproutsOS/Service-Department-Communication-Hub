export interface TimeCardDayPunch {
  date: string; // YYYY-MM-DD
  dayName: string; // Wednesday .. Tuesday
  in1: string; // HH:MM or raw input
  out1: string;
  in2: string;
  out2: string;
}

export interface TechTimeCardEntry {
  id: string; // `${weekStartDate}__${normalizedTechKey}`
  weekStartDate: string; // Wednesday YYYY-MM-DD
  weekEndDate: string; // Tuesday YYYY-MM-DD
  weekLabel: string; // e.g., "Pay Period: Dec 2 - 8, 2026"
  techName: string;
  days: TimeCardDayPunch[];
  isLocked?: boolean;
  lockedAt?: string;
  lockedBy?: string;
  updatedAt: string;
}

export interface DailyTimeCardAggregate {
  date: string;
  totalMinutes: number;
  totalHours: number; // rounded to 2 decimal places
  techBreakdown: {
    techName: string;
    minutes: number;
    hours: number;
  }[];
}
