"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "./config";

let cached: SupabaseClient | null | undefined;

/**
 * 브라우저용 Supabase 클라이언트.
 * 환경 변수가 없으면 null 을 돌려준다 — 호출하는 쪽은 localStorage 모드로 넘어간다.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  // 서버 렌더 중에는 만들지도, null 을 캐시하지도 않는다.
  if (typeof window === "undefined") return null;
  if (cached !== undefined) return cached;
  if (!isSupabaseConfigured()) {
    cached = null;
    return cached;
  }
  cached = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { flowType: "pkce", detectSessionInUrl: false },
  });
  return cached;
}
