import { SITE_CONFIG } from '../config/site';

const KST_TZ = SITE_CONFIG.timezone;

const WEEKDAY_LABELS: Record<number, string> = {
  1: '월',
  2: '화',
  3: '수',
  4: '목',
  5: '금',
  6: '토',
  7: '일',
};

const WEEKDAY_NAME_TO_NUM: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export interface KstParts {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  hour: number;
  minute: number;
  weekday: number; // 월=1 ~ 일=7
  weekdayLabel: string;
}

/**
 * Date 또는 ISO 문자열을 Asia/Seoul 기준의 날짜/시간/요일 정보로 변환합니다.
 */
export function getKstParts(input: Date | string): KstParts {
  const date = typeof input === 'string' ? new Date(input) : input;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: KST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const rawHour = Number(map.hour ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute ?? '0');
  const weekday = WEEKDAY_NAME_TO_NUM[map.weekday ?? 'Mon'] ?? 1;

  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    hour,
    minute,
    weekday,
    weekdayLabel: WEEKDAY_LABELS[weekday],
  };
}

/**
 * 오늘/내일의 KST 날짜 문자열(YYYY-MM-DD)을 반환합니다.
 */
export function getKstDateString(dayOffset = 0): string {
  const now = new Date();
  const kstToday = getKstParts(now).dateStr;
  const [y, m, d] = kstToday.split('-').map(Number);
  const targetUtc = Date.UTC(y, m - 1, d + dayOffset, 0, 0, 0);
  return getKstParts(new Date(targetUtc)).dateStr;
}

/**
 * KST 날짜(YYYY-MM-DD)와 시간(HH:MM)을 ISO timestamptz 문자열(+09:00)로 만듭니다.
 */
export function buildKstIso(dateStr: string, timeStr: string): string {
  const normalizedTime = timeStr.slice(0, 5);
  return `${dateStr}T${normalizedTime}:00+09:00`;
}

/**
 * 시간 문자열(HH:MM:SS -> HH:MM)로 정리합니다.
 */
export function formatTimeShort(timeStr: string): string {
  return timeStr.slice(0, 5);
}

/**
 * KST 기준 보기 좋은 일시 문자열 (예: "오늘 14:30", "내일 10:00", "12/30(수) 15:00")
 */
export function formatKstSlotLabel(isoStr: string): string {
  const parts = getKstParts(isoStr);
  const todayStr = getKstDateString(0);
  const tomorrowStr = getKstDateString(1);

  if (parts.dateStr === todayStr) {
    return `오늘 ${parts.timeStr}`;
  }
  if (parts.dateStr === tomorrowStr) {
    return `내일 ${parts.timeStr}`;
  }
  const [, month, day] = parts.dateStr.split('-');
  return `${Number(month)}/${Number(day)}(${parts.weekdayLabel}) ${parts.timeStr}`;
}

/**
 * KST 날짜 문자열(YYYY-MM-DD)을 짧은 한글 형식으로 변환 (예: "2026.12.28" -> "12.28")
 */
export function formatShortDate(dateStr: string): string {
  const [, m, d] = dateStr.split('-');
  return `${Number(m)}/${Number(d)}`;
}

/**
 * 요일 배열([1,2,3,4,5])을 읽기 쉬운 문자열로 변환 (예: "월~금", "매일", "월·수·금")
 */
export function formatWeekdays(weekdays: number[]): string {
  const sorted = [...new Set(weekdays)].sort((a, b) => a - b);
  if (sorted.length === 7) return '매일';
  if (
    sorted.length === 5 &&
    sorted.every((day, idx) => day === idx + 1)
  ) {
    return '평일(월~금)';
  }
  if (sorted.length === 2 && sorted[0] === 6 && sorted[1] === 7) {
    return '주말(토·일)';
  }
  return sorted.map((d) => WEEKDAY_LABELS[d] ?? '').filter(Boolean).join('·');
}

/**
 * 슬롯 등록용 30분 간격 시간 버튼 목록 생성 (예: ["09:00", "09:30", ... "21:00"])
 */
export function getSlotTimeOptions(): string[] {
  const options: string[] = [];
  const startMinutes = SITE_CONFIG.slotStartHour * 60;
  const endMinutes = SITE_CONFIG.slotEndHour * 60;
  const step = SITE_CONFIG.slotStepMinutes;

  for (let m = startMinutes; m <= endMinutes; m += step) {
    const h = Math.floor(m / 60);
    const min = m % 60;
    options.push(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
  }
  return options;
}

/**
 * 숫자 금액을 "55,000원" 형태로 변환합니다.
 */
export function formatKrw(amount: number): string {
  return `${amount.toLocaleString('ko-KR')}원`;
}

export const ALL_WEEKDAYS = [
  { value: 1, label: '월' },
  { value: 2, label: '화' },
  { value: 3, label: '수' },
  { value: 4, label: '목' },
  { value: 5, label: '금' },
  { value: 6, label: '토' },
  { value: 7, label: '일' },
] as const;

const TEN_MIN_MS = 10 * 60 * 1000;
const DAY_24H_MS = 24 * 60 * 60 * 1000;

export interface EditCooldownInfo {
  canEdit: boolean;
  inGracePeriod: boolean;
  nextEditAtLabel: string | null;
}

/**
 * 시술/할인의 24시간 수정 쿨타임(등록 후 10분 오타 유예 포함) 상태를 계산합니다.
 */
export function getEditCooldownInfo(
  createdAt: string,
  lastOwnerEditedAt: string | null | undefined,
  status: string
): EditCooldownInfo {
  if (status === 'rejected') {
    return { canEdit: true, inGracePeriod: false, nextEditAtLabel: null };
  }

  const nowMs = Date.now();
  const createdMs = new Date(createdAt).getTime();
  if (nowMs - createdMs <= TEN_MIN_MS) {
    return { canEdit: true, inGracePeriod: true, nextEditAtLabel: null };
  }

  if (!lastOwnerEditedAt) {
    return { canEdit: true, inGracePeriod: false, nextEditAtLabel: null };
  }

  const lastEditedMs = new Date(lastOwnerEditedAt).getTime();
  const nextEditMs = lastEditedMs + DAY_24H_MS;
  if (nowMs < nextEditMs) {
    return {
      canEdit: false,
      inGracePeriod: false,
      nextEditAtLabel: formatKstSlotLabel(new Date(nextEditMs).toISOString()),
    };
  }

  return { canEdit: true, inGracePeriod: false, nextEditAtLabel: null };
}
