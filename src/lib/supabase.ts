import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

/**
 * 안전장치: 실수로 service_role 키를 프런트엔드에 넣지 못하도록 기본 형식 검증
 * (secret/service_role 키는 브라우저 코드에 절대 사용하면 안 됩니다.)
 */
function looksLikeSecretKey(key: string): boolean {
  return key.startsWith('sb_secret_');
}

export const isSupabaseKeyUnsafe = looksLikeSecretKey(supabasePublishableKey);

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabasePublishableKey) &&
  !supabaseUrl.includes('your-project-id') &&
  !supabasePublishableKey.includes('your_key_here') &&
  !isSupabaseKeyUnsafe;

/**
 * 환경변수가 설정되기 전에도 앱이 흰 화면으로 죽지 않도록 null을 허용합니다.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
