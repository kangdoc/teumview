import { supabase } from './supabase';
import { buildKstIso, getKstDateString, getKstParts } from './time';
import type { ClickEvent, ClickType } from '../types/database';

const CLICK_DEDUPE_WINDOW_MS = 10 * 60 * 1000;
const STORAGE_PREFIX = 'teumview:click:';

export const CLICK_DISCLAIMER =
  '클릭 수이며 실제 통화, 예약, 방문 수가 아닙니다.';

export type StatsPeriod = 'today' | '7d' | '30d';

export interface ClickCounts {
  call: number;
  booking: number;
  total: number;
}

export const STATS_PERIOD_LABELS: Record<StatsPeriod, string> = {
  today: '오늘',
  '7d': '최근 7일',
  '30d': '최근 30일',
};

/**
 * 같은 브라우저 탭에서 같은 시술의 같은 버튼을 10분 이내에 다시 누른 경우
 * 중복 기록하지 않도록 sessionStorage로 확인합니다.
 * (저장소가 막혀 있는 환경에서도 전화/예약 동작을 방해하지 않습니다.)
 */
function shouldSkipDuplicateClick(treatmentId: string, type: ClickType): boolean {
  try {
    const key = `${STORAGE_PREFIX}${treatmentId}:${type}`;
    const raw = window.sessionStorage.getItem(key);
    const nowMs = Date.now();
    if (raw) {
      const lastMs = Number(raw);
      if (Number.isFinite(lastMs) && nowMs - lastMs < CLICK_DEDUPE_WINDOW_MS) {
        return true;
      }
    }
    window.sessionStorage.setItem(key, String(nowMs));
    return false;
  } catch {
    return false;
  }
}

/**
 * 전화·예약 버튼 클릭을 비동기로 기록합니다.
 * 기록이 실패하거나 느려도 링크 이동(tel: / https://)을 절대 막지 않습니다.
 */
export function recordClickNonBlocking(treatmentId: string, type: ClickType): void {
  if (!supabase || !treatmentId) return;
  if (shouldSkipDuplicateClick(treatmentId, type)) return;

  try {
    void Promise.resolve(
      supabase.rpc('record_click', {
        treatment_id: treatmentId,
        type,
      })
    ).catch(() => {
      // 기록 실패는 사용자 경험을 방해하지 않도록 조용히 무시합니다.
    });
  } catch {
    // 동기 예외도 무시해 전화/예약 연결이 항상 즉시 실행되게 합니다.
  }
}

/**
 * Asia/Seoul 기준 최근 30일(오늘 포함 30일) 시작 시각의 ISO 문자열을 반환합니다.
 */
export function getKst30DaysStartIso(): string {
  const startDate = getKstDateString(-29);
  return buildKstIso(startDate, '00:00');
}

/**
 * 주어진 클릭 이벤트가 Asia/Seoul 기준 선택 기간에 포함되는지 판별합니다.
 */
export function isEventInPeriod(createdAtIso: string, period: StatsPeriod): boolean {
  const eventDate = getKstParts(createdAtIso).dateStr;
  const todayStr = getKstDateString(0);
  if (period === 'today') {
    return eventDate === todayStr;
  }
  const offset = period === '7d' ? -6 : -29;
  const startStr = getKstDateString(offset);
  return eventDate >= startStr && eventDate <= todayStr;
}

export function summarizeClicks(events: ClickEvent[], period: StatsPeriod): ClickCounts {
  let call = 0;
  let booking = 0;
  for (const ev of events) {
    if (!isEventInPeriod(ev.created_at, period)) continue;
    if (ev.type === 'call') call += 1;
    else if (ev.type === 'booking') booking += 1;
  }
  return { call, booking, total: call + booking };
}

export function emptyClickCounts(): ClickCounts {
  return { call: 0, booking: 0, total: 0 };
}
