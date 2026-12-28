import type { ApprovalStatus } from '../types/database';

const STATUS_META: Record<
  ApprovalStatus,
  { label: string; className: string }
> = {
  pending: {
    label: '승인 대기',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  approved: {
    label: '승인됨',
    className: 'bg-brand-light text-brand-dark border-brand-border',
  },
  rejected: {
    label: '반려됨',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
};

export function StatusBadge({ status }: { status: ApprovalStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
