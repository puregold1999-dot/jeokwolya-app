/**
 * Supabase 환경 변수 확인.
 *
 * 두 값이 모두 채워져 있을 때만 로그인 · 서버 저장이 켜지고,
 * 비어 있으면 앱은 예전처럼 브라우저(localStorage)만으로 100% 동작한다.
 * (env 가 없어도 build/runtime 어디서도 throw 하지 않는다.)
 */

function readEnv(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

export const SUPABASE_URL = readEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
export const SUPABASE_ANON_KEY = readEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

export function isSupabaseConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;
}
