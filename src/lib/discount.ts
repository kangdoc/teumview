import type { Discount } from '../types/database';
import { formatTimeShort, getKstParts } from './time';

/**
 * 특정 빈 시간(startsAtIso, Asia/Seoul 기준)이 할인 조건에 해당하는지 판별합니다.
 * 조건:
 *   1. status === 'approved'
 *   2. start_date <= KST 날짜 <= end_date
 *   3. KST 요일(월=1 ~ 일=7)이 weekdays 배열에 포함
 *   4. start_time <= KST 시각 < end_time
 */
export function isDiscountApplicableAt(discount: Discount, startsAtIso: string): boolean {
  if (discount.status !== 'approved') return false;

  const parts = getKstParts(startsAtIso);
  if (parts.dateStr < discount.start_date || parts.dateStr > discount.end_date) {
    return false;
  }
  if (!discount.weekdays.includes(parts.weekday)) {
    return false;
  }

  const startHHMM = formatTimeShort(discount.start_time);
  const endHHMM = formatTimeShort(discount.end_time);
  return parts.timeStr >= startHHMM && parts.timeStr < endHHMM;
}

/**
 * 조건을 충족하는 승인된 할인 중 적용할 1개를 반환합니다.
 * 여러 개가 동시에 해당하면 할인가가 가장 낮은 항목을 선택합니다.
 */
export function findApplicableDiscount(
  discounts: Discount[],
  startsAtIso: string,
  originalPrice: number
): Discount | null {
  const matched = discounts.filter(
    (d) =>
      d.discount_price > 0 &&
      d.discount_price < originalPrice &&
      isDiscountApplicableAt(d, startsAtIso)
  );

  if (matched.length === 0) return null;

  matched.sort((a, b) => a.discount_price - b.discount_price);
  return matched[0];
}
