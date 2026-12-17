import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 오픈 리다이렉트 방지: 같은 사이트의 경로만 허용한다. */
function safeNext(value: string | null): string {
  if (!value) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

/**
 * 매직 링크 · Google 로그인 공용 콜백.
 *  - OAuth / 매직 링크(PKCE): ?code=... → exchangeCodeForSession
 *  - 매직 링크(token_hash 방식): ?token_hash=...&type=email → verifyOtp
 * Supabase 환경 변수가 없으면 아무것도 하지 않고 홈으로 돌려보낸다.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const redirectTo = new URL(next, url.origin);

  const providerError = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (providerError) {
    redirectTo.searchParams.set("auth_error", providerError.slice(0, 200));
    return NextResponse.redirect(redirectTo);
  }

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    redirectTo.searchParams.set("auth_error", "supabase_not_configured");
    return NextResponse.redirect(redirectTo);
  }

  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) redirectTo.searchParams.set("auth_error", error.message);
    } else if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: type as "email" | "magiclink" | "signup" | "recovery" | "invite" | "email_change",
      });
      if (error) redirectTo.searchParams.set("auth_error", error.message);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    redirectTo.searchParams.set("auth_error", reason.slice(0, 200));
  }

  return NextResponse.redirect(redirectTo);
}
