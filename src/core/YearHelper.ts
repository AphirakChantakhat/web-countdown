export type TimezoneMode = 'thailand' | 'local';

export interface ActiveYearInfo {
  currentAdYear: number;
  targetAdYear: number;
  prevAdYear: number;
  targetBeYear: number;
  prevBeYear: number;
  targetTimestampMs: number;
  timezoneShort: string;
  timezoneThaiNote: string;
}

/**
 * Computes the active New Year celebration year automatically for ANY year forever:
 * - On Jan 1 (00:00:00 - 23:59:59): keeps celebrating the brand-new year so reloads/replays still work all day!
 * - From Jan 2 to Dec 31: counts down to the upcoming New Year (currentYear + 1).
 */
export function getActiveYearInfo(
  mode: TimezoneMode = 'thailand',
  nowMs: number = Date.now()
): ActiveYearInfo {
  if (mode === 'thailand') {
    // Shift UTC timestamp by +7 hours to inspect exact Thailand calendar date without locale dependency
    const bkkDate = new Date(nowMs + 7 * 3600 * 1000);
    const currentAdYear = bkkDate.getUTCFullYear();
    const month = bkkDate.getUTCMonth(); // 0 = January
    const day = bkkDate.getUTCDate();

    const isNewYearsDay = month === 0 && day === 1;
    const targetAdYear = isNewYearsDay ? currentAdYear : currentAdYear + 1;
    const prevAdYear = targetAdYear - 1;
    const targetTimestampMs = Date.parse(`${targetAdYear}-01-01T00:00:00+07:00`);

    return {
      currentAdYear,
      targetAdYear,
      prevAdYear,
      targetBeYear: targetAdYear + 543,
      prevBeYear: prevAdYear + 543,
      targetTimestampMs,
      timezoneShort: 'UTC+7',
      timezoneThaiNote: 'เวลาประเทศไทย (UTC+7)',
    };
  }

  // Local device timezone mode (for anyone celebrating worldwide!)
  const localDate = new Date(nowMs);
  const currentAdYear = localDate.getFullYear();
  const isNewYearsDay = localDate.getMonth() === 0 && localDate.getDate() === 1;
  const targetAdYear = isNewYearsDay ? currentAdYear : currentAdYear + 1;
  const prevAdYear = targetAdYear - 1;
  const targetTimestampMs = new Date(targetAdYear, 0, 1, 0, 0, 0, 0).getTime();

  const offsetMin = -localDate.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absH = Math.floor(Math.abs(offsetMin) / 60);
  const absM = Math.abs(offsetMin) % 60;
  const utcLabel = absM === 0 ? `UTC${sign}${absH}` : `UTC${sign}${absH}:${String(absM).padStart(2, '0')}`;
  const iana = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return {
    currentAdYear,
    targetAdYear,
    prevAdYear,
    targetBeYear: targetAdYear + 543,
    prevBeYear: prevAdYear + 543,
    targetTimestampMs,
    timezoneShort: utcLabel,
    timezoneThaiNote: iana ? `เวลาท้องถิ่น (${iana} · ${utcLabel})` : `เวลาท้องถิ่น (${utcLabel})`,
  };
}
