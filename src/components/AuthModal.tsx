"use client";

import { useEffect, useState } from "react";
import type { CloudStatus } from "@/lib/supabase/useCloudSync";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  configured: boolean;
  email: string | null;
  status: CloudStatus;
  onSendMagicLink: (email: string) => Promise<void>;
  onGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const STATUS_LABEL: Record<CloudStatus, string> = {
  local: "이 브라우저에만 저장 중",
  connecting: "서버 연결 중…",
  synced: "서버에 저장됨",
  error: "저장 실패",
};

export default function AuthModal({
  open,
  onClose,
  configured,
  email,
  status,
  onSendMagicLink,
  onGoogle,
  onSignOut,
}: AuthModalProps) {
  const [address, setAddress] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSending(false);
    setError(null);
    setSentTo(null);
  }, [open]);

  if (!open) return null;

  const handleMagicLink = async () => {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      await onSendMagicLink(address);
      setSentTo(address.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    try {
      await onGoogle();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-[#04050a]/70 backdrop-blur-sm lg:items-center lg:justify-center"
      onClick={onClose}
      role="presentation"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="로그인 · 저장"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[86dvh] w-full animate-rise overflow-y-auto rounded-t-2xl border-t border-white/[0.13] bg-[#12141b] p-4 pb-[calc(16px+env(safe-area-inset-bottom))] shadow-[0_-24px_64px_-24px_#000] lg:max-w-[420px] lg:rounded-2xl lg:border lg:border-white/[0.13] lg:p-5"
      >
        <div className="mb-3 flex items-start justify-between gap-2.5">
          <div>
            <h2 className="text-[15px] font-bold tracking-tight">로그인 · 저장</h2>
            <p className="mt-0.5 font-mono text-[8.5px] tracking-[0.1em] text-ink-faint">
              CLOUD SAVE · 크레딧 · 호감도 · 컷신 · 대화
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="h-[26px] w-[26px] shrink-0 rounded-full bg-white/[0.06] text-[13px] leading-none text-ink-dim"
          >
            ✕
          </button>
        </div>

        {!configured ? (
          <div className="rounded-[10px] border border-amber/25 bg-amber/[0.06] p-3">
            <p className="text-[12px] font-semibold text-amber">아직 서버 저장이 꺼져 있습니다</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-dim">
              앱은 지금처럼 <b className="text-ink-text">이 브라우저(localStorage)</b>에 진행 상황을
              저장하며 100% 동작합니다. 계정 저장을 켜려면 프로젝트에{" "}
              <code className="rounded bg-white/[0.07] px-1 py-0.5 text-[10px]">NEXT_PUBLIC_SUPABASE_URL</code>
              {" · "}
              <code className="rounded bg-white/[0.07] px-1 py-0.5 text-[10px]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>
              를 넣고 다시 배포하면 됩니다. (README 6장 참고)
            </p>
          </div>
        ) : email ? (
          <div className="space-y-3">
            <div className="rounded-[10px] border border-white/10 bg-[#0c0d12] p-3">
              <p className="text-[10px] font-semibold tracking-[0.05em] text-ink-faint">로그인한 계정</p>
              <p className="mt-1 truncate text-[13px] font-semibold text-ink-text">{email}</p>
              <p
                className={`mt-1.5 font-mono text-[9px] tracking-[0.05em] ${
                  status === "error" ? "text-[#ff8d80]" : "text-[#7fd6a8]"
                }`}
              >
                ● {STATUS_LABEL[status]}
              </p>
            </div>

            <p className="text-[11px] leading-relaxed text-ink-faint">
              크레딧 · 호감도 · 유저노트 · 해금한 컷신 · 최근 대화가 계정에 저장됩니다. 다른 기기에서
              같은 계정으로 로그인하면 이어서 플레이할 수 있습니다.
            </p>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full rounded-[10px] border border-white/[0.1] px-3 py-2.5 text-[12px] font-semibold text-ink-dim transition hover:bg-white/[0.05] hover:text-ink-text"
            >
              로그아웃
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[11.5px] leading-relaxed text-ink-dim">
              로그인하면 크레딧 · 호감도 · 컷신 · 대화가 계정에 저장되어 기기를 바꿔도 이어집니다.
              로그인하지 않아도 앱은 지금처럼 브라우저에 저장되며 그대로 플레이됩니다.
            </p>

            <div>
              <label htmlFor="auth-email" className="mb-1 block text-[10px] font-semibold tracking-[0.05em] text-ink-faint">
                이메일로 매직 링크 받기
              </label>
              <div className="flex gap-1.5">
                <input
                  id="auth-email"
                  type="email"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  inputMode="email"
                  className="min-w-0 flex-1 rounded-[10px] border border-white/[0.09] bg-[#15171f] px-3 py-2.5 text-[14px] text-ink-text outline-none transition placeholder:text-[13px] placeholder:text-[#5f5b68] focus:border-rose/50"
                />
                <button
                  type="button"
                  onClick={() => void handleMagicLink()}
                  disabled={sending || address.trim().length === 0}
                  className="shrink-0 rounded-[10px] bg-[linear-gradient(135deg,#f2695e,#d0483f)] px-3.5 py-2.5 text-[12px] font-bold text-white shadow-[0_12px_24px_-14px_rgba(242,105,94,0.9)] transition active:translate-y-px disabled:opacity-55"
                >
                  {sending ? "보내는 중" : "링크 보내기"}
                </button>
              </div>
              {sentTo && (
                <p className="mt-2 rounded-[8px] border border-[#7fd6a8]/25 bg-[#7fd6a8]/[0.08] px-2.5 py-2 text-[11px] leading-relaxed text-[#9fe3c0]">
                  <b>{sentTo}</b> 로 로그인 링크를 보냈습니다. 메일함에서 링크를 눌러 주세요.
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="h-px flex-1 bg-white/[0.08]" />
              <span className="font-mono text-[9px] tracking-[0.1em] text-ink-faint">OR</span>
              <span className="h-px flex-1 bg-white/[0.08]" />
            </div>

            <button
              type="button"
              onClick={() => void handleGoogle()}
              className="flex w-full items-center justify-center gap-2 rounded-[10px] border border-white/[0.12] bg-white/[0.06] px-3 py-2.5 text-[12.5px] font-semibold text-ink-text transition hover:bg-white/[0.1]"
            >
              <span aria-hidden="true" className="text-[13px]">
                🔵
              </span>
              Google 계정으로 계속
            </button>

            {error && (
              <p className="rounded-[8px] border border-rose/30 bg-rose/[0.08] px-2.5 py-2 text-[11px] leading-relaxed text-[#ffc4bd]">
                {error}
              </p>
            )}

            <p className="text-[10px] leading-relaxed text-ink-faint">
              로그인하면 크레딧·호감도·해금 컷신·최근 대화 40줄이 서버에 저장됩니다. 계정을 지우면
              함께 삭제됩니다. 이 앱은 성인 대상 사극 로맨스이며, 대화는 캐릭터 몰입용으로만 쓰입니다.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
