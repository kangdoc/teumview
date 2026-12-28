import { SITE_CONFIG } from '../config/site';

/**
 * 공백과 대소문자를 제거해 금지어 우회 입력까지 잡아냅니다.
 */
export function findProhibitedWord(text: string): string | null {
  const normalized = text.toLowerCase().replace(/\s+/g, '');
  for (const word of SITE_CONFIG.prohibitedWords) {
    const target = word.toLowerCase().replace(/\s+/g, '');
    if (normalized.includes(target)) {
      return word;
    }
  }
  return null;
}

export function validateProhibitedField(fieldLabel: string, value: string): string | null {
  const found = findProhibitedWord(value);
  if (found) {
    return `${fieldLabel} 항목에 사용할 수 없는 표현("${found}")이 포함되어 있습니다. 의료법 기준에 맞게 수정해 주세요.`;
  }
  return null;
}

export function validateHttpsUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return '예약 페이지 링크를 입력해 주세요.';
  }
  if (!/^https:\/\/[^\s]+$/.test(trimmed)) {
    return '예약 링크는 https:// 로 시작하는 올바른 주소여야 합니다.';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return '예약 링크는 보안 연결(https://)만 등록할 수 있습니다.';
    }
  } catch {
    return '올바른 주소(URL) 형식으로 입력해 주세요.';
  }
  return null;
}

/**
 * Supabase 에러 메시지를 초보자와 병원 사용자가 이해하기 쉬운 한국어로 바꿉니다.
 */
export function toKoreanErrorMessage(error: unknown, fallback = '요청 처리 중 오류가 발생했습니다.'): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : '';

  if (!raw) return fallback;

  const lower = raw.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return '이메일 또는 비밀번호가 올바르지 않습니다.';
  }
  if (lower.includes('email not confirmed')) {
    return '이메일 인증이 완료되지 않았습니다. 메일함을 확인해 주세요.';
  }
  if (lower.includes('user already registered')) {
    return '이미 가입된 이메일 주소입니다. 로그인해 주세요.';
  }
  if (lower.includes('password should be at least')) {
    return '비밀번호는 6자 이상 입력해 주세요.';
  }
  if (lower.includes('unable to validate email')) {
    return '올바른 이메일 주소 형식으로 입력해 주세요.';
  }
  if (lower.includes('duplicate key value')) {
    return '이미 등록된 항목이 있습니다.';
  }
  if (lower.includes('row-level security policy')) {
    return '이 작업을 수행할 권한이 없습니다.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return '네트워크 연결을 확인한 뒤 다시 시도해 주세요.';
  }
  return raw;
}
