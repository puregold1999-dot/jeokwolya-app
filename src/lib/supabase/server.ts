import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "./config";

/**
 * 서버(Route Handler · Server Component)용 Supabase 클라이언트.
 * 환경 변수가 없으면 null 을 돌려준다 — 호출하는 쪽에서 분기한다.
 * 요청마다 새로 만든다(절대 재사용하지 않는다).
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured()) return null;

  const cookieStore = await cookies();

  return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          /* Server Component 에서는 쿠키를 쓸 수 없다. Route Handler 에서는 쓰인다. */
        }
      },
    },
  });
}
