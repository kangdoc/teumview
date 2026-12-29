export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface Clinic {
  id: string;
  owner_id: string;
  name: string;
  address: string;
  sido: string;
  district: string;
  dong: string;
  lat: number | null;
  lng: number | null;
  phone: string;
  booking_url: string;
  status: ApprovalStatus;
  reject_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface Treatment {
  id: string;
  clinic_id: string;
  name: string;
  category: string;
  duration_min: number;
  price: number;
  caution: string;
  status: ApprovalStatus;
  reject_reason: string | null;
  last_owner_edited_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Discount {
  id: string;
  treatment_id: string;
  discount_price: number;
  target: string;
  start_date: string; // YYYY-MM-DD
  end_date: string;   // YYYY-MM-DD
  weekdays: number[]; // 월=1 ~ 일=7
  start_time: string; // HH:MM:SS or HH:MM
  end_time: string;   // HH:MM:SS or HH:MM
  status: ApprovalStatus;
  reject_reason: string | null;
  last_owner_edited_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Slot {
  id: string;
  clinic_id: string;
  treatment_id: string;
  starts_at: string; // ISO timestamptz
  is_open: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminRecord {
  user_id: string;
}

export type ClickType = 'call' | 'booking';

export interface ClickEvent {
  id: string;
  clinic_id: string;
  treatment_id: string;
  type: ClickType;
  created_at: string;
}
