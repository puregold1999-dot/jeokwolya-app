"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AuthModal from "@/components/AuthModal";
import { useCloudSync, type SyncMessage } from "@/lib/supabase/useCloudSync";
import {
  CUTSCENES,
  CUT_ORDER,
  EVENT_CUT_ORDER,
  MODEL_TIERS,
  SUGGESTIONS,
  character,
  clampAffinity,
  getAffinityTier,
  isCutAvailable,
  normalizeMood,
  pendingEventCuts,
  type CutsceneKey,
  type ModelTier,
  type Mood,
} from "@/lib/character";

/* ────────────────────────────────────────────────────────────
 * 타입 · 상수
 * ──────────────────────────────────────────────────────────── */

type Role = "user" | "assistant" | "system";

interface FeedMessage {
  id: string;
  role: Role;
  text: string;
  mood?: Mood;
  model?: string;
  tier?: ModelTier;
  mock?: boolean;
  delta?: number;
  lore?: string[];
  cut?: CutsceneKey;
  cutLabel?: string;
}

interface ChatResponse {
  reply?: string;
  mood?: string;
  affinityDelta?: number;
  matchedLore?: string[];
  model?: string;
  tier?: string;
  mock?: boolean;
  notice?: string;
  error?: string;
  suggestions?: string[];
}

interface ParsedLine {
  kind: "narration" | "dialogue";
  text: string;
}

const STORAGE = {
  affinity: "jeokwolya.affinity.v1",
  credits: "jeokwolya.credits.v1",
  note: "jeokwolya.usernote.v1",
  unlocked: "jeokwolya.unlocked.v1",
  chat: "jeokwolya.chat.v1",
} as const;

const START_CREDITS = 30;
const START_AFFINITY = 8;
const MAX_HISTORY = 40;
/** 이벤트 컷을 해금할 때 함께 오르는 호감도 */
const EVENT_CUT_BONUS = 6;

/* ────────────────────────────────────────────────────────────
 * 유틸
 * ──────────────────────────────────────────────────────────── */

function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function stripMarks(line: string): string {
  return line
    .replace(/^\*+/, "")
    .replace(/\*+$/, "")
    .replace(/^["“'‘「]+/, "")
    .replace(/["”'’」]+$/, "")
    .trim();
}

/** 지문(*...*)과 대사("...")를 줄 단위로 분리한다. */
function parseScene(text: string): ParsedLine[] {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const parsed: ParsedLine[] = [];

  for (const line of lines) {
    // 한 줄에 지문과 대사가 붙은 경우 (예: *...* "...")를 나눠 읽는다.
    const mixed = line.match(/^\*([^*]+)\*\s*["“]([^"”]+)["”]\s*$/);
    if (mixed) {
      parsed.push({ kind: "narration", text: mixed[1].trim() });
      parsed.push({ kind: "dialogue", text: mixed[2].trim() });
      continue;
    }
    if (line.startsWith("*") || line.startsWith("(")) {
      parsed.push({ kind: "narration", text: stripMarks(line) });
      continue;
    }
    if (/^["“'‘「]/.test(line)) {
      parsed.push({ kind: "dialogue", text: stripMarks(line) });
      continue;
    }
    parsed.push({
      kind: line.includes('"') || line.includes("“") ? "dialogue" : "narration",
      text: stripMarks(line),
    });
  }

  return parsed;
}

function openingMessage(): FeedMessage {
  return { id: "opening", role: "assistant", text: character.openingNarration, mood: "cold" };
}

/* ────────────────────────────────────────────────────────────
 * 화면
 * ──────────────────────────────────────────────────────────── */

export default function Page() {
  const [messages, setMessages] = useState<FeedMessage[]>([openingMessage()]);
  const [affinity, setAffinity] = useState(START_AFFINITY);
  const [credits, setCredits] = useState(START_CREDITS);
  const [modelTier, setModelTier] = useState<ModelTier>("basic");
  const [userNote, setUserNote] = useState("");
  const [unlocked, setUnlocked] = useState<CutsceneKey[]>([]);
  const [stageCut, setStageCut] = useState<CutsceneKey>("cold");
  const [flashKey, setFlashKey] = useState(0);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "note" | "album">(null);
  const [lockShake, setLockShake] = useState<CutsceneKey | null>(null);
  const [armedReset, setArmedReset] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const affinityTier = useMemo(() => getAffinityTier(affinity), [affinity]);
  const tierInfo = MODEL_TIERS[modelTier];
  /** 호감도 문턴은 채웠는데 아직 해금하지 않은 이벤트 컷 */
  const pendingEvents = useMemo(() => pendingEventCuts(affinity, unlocked), [affinity, unlocked]);
  const unlockedEventCount = EVENT_CUT_ORDER.filter((key) => unlocked.includes(key)).length;
  /** 아직 호감도가 모자란 가장 가까운 이벤트 컷 */
  const nextLockedCut = EVENT_CUT_ORDER.map((key) => CUTSCENES[key]).find(
    (cut) => !unlocked.includes(cut.key) && affinity < (cut.requiredAffinity ?? 100),
  );
  const currentCut = CUTSCENES[stageCut];
  const chipList = suggestions ?? SUGGESTIONS[affinityTier.id];

  /* ── 계정 저장 (Supabase) ─────────────────────────────── */
  const syncMessages = useMemo<SyncMessage[]>(
    () =>
      messages.map((message) => ({
        id: message.id,
        role: message.role,
        text: message.text,
        mood: message.mood ?? null,
      })),
    [messages],
  );

  const cloud = useCloudSync({
    ready: hydrated,
    characterId: character.id,
    credits,
    affinity,
    userNote,
    unlocked,
    messages: syncMessages,
    onRestore: (state) => {
      setCredits(state.credits);
      setAffinity(clampAffinity(state.affinity));
      setUserNote(state.userNote);
      setUnlocked(state.unlockedCuts.filter((key): key is CutsceneKey => CUT_ORDER.includes(key as CutsceneKey)));

      const restored: FeedMessage[] = state.messages.flatMap((message) => {
        if (message.role !== "user" && message.role !== "assistant" && message.role !== "system") return [];
        return [
          {
            id: message.id,
            role: message.role,
            text: message.text,
            mood: message.mood ? normalizeMood(message.mood) : undefined,
          },
        ];
      });

      setMessages(restored.length > 0 ? [openingMessage(), ...restored] : [openingMessage()]);

      const lastMood = [...state.messages]
        .reverse()
        .find((message) => message.role === "assistant" && message.mood)?.mood;
      if (lastMood) setStageCut(normalizeMood(lastMood));
    },
  });

  /* ── 저장된 상태 불러오기 ───────────────────────────── */
  useEffect(() => {
    try {
      const storedAffinity = localStorage.getItem(STORAGE.affinity);
      if (storedAffinity !== null) {
        const value = Number.parseInt(storedAffinity, 10);
        if (Number.isFinite(value)) setAffinity(clampAffinity(value));
      }
      const storedCredits = localStorage.getItem(STORAGE.credits);
      if (storedCredits !== null) {
        const value = Number.parseInt(storedCredits, 10);
        if (Number.isFinite(value)) setCredits(Math.max(0, Math.min(9999, value)));
      }
      const storedNote = localStorage.getItem(STORAGE.note);
      if (storedNote) setUserNote(storedNote);

      const storedUnlocked = localStorage.getItem(STORAGE.unlocked);
      if (storedUnlocked) {
        const parsed = JSON.parse(storedUnlocked) as unknown;
        if (Array.isArray(parsed)) {
          setUnlocked(parsed.filter((key): key is CutsceneKey => CUT_ORDER.includes(key as CutsceneKey)));
        }
      }

      const storedChat = localStorage.getItem(STORAGE.chat);
      if (storedChat) {
        const parsed = JSON.parse(storedChat) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed as FeedMessage[]);
        }
      }
    } catch {
      /* 저장소를 못 읽어도 앱은 그대로 동작한다. */
    }
    setHydrated(true);
  }, []);

  /* ── 상태 저장 ──────────────────────────────────────── */
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE.affinity, String(affinity));
    } catch {}
  }, [affinity, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE.credits, String(credits));
    } catch {}
  }, [credits, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE.unlocked, JSON.stringify(unlocked));
    } catch {}
  }, [unlocked, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE.note, userNote);
    } catch {}
    if (!userNote) return;
    setNoteSaved(true);
    const timer = window.setTimeout(() => setNoteSaved(false), 1200);
    return () => window.clearTimeout(timer);
  }, [userNote, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE.chat, JSON.stringify(messages.slice(-MAX_HISTORY)));
    } catch {}
  }, [messages, hydrated]);

  /* ── 호감도 단계가 바뀌면 추천 대사를 기본값으로 되돌린다 ── */
  useEffect(() => {
    setSuggestions(null);
  }, [affinityTier.id]);

  /* ── 무대 좌우 스크롤 ───────────────────────────────── */
  useEffect(() => {
    if (!hydrated) return;
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, busy, pendingEvents.length, hydrated]);

  /* ── 이벤트 컷 해금 ─────────────────────────────────── */
  const triggerFlash = useCallback(() => setFlashKey((key) => key + 1), []);

  const unlockEvent = useCallback(
    (key: CutsceneKey) => {
      const cut = CUTSCENES[key];
      if (!cut.locked || unlocked.includes(key)) return;
      const price = cut.price ?? 0;
      if (affinity < (cut.requiredAffinity ?? 100)) return;

      if (credits < price) {
        setLockShake(key);
        window.setTimeout(() => setLockShake((current) => (current === key ? null : current)), 700);
        return;
      }

      setCredits((value) => value - price);
      setUnlocked((prev) => [...prev, key]);
      setStageCut(key);
      triggerFlash();
      setAffinity((value) => clampAffinity(value + EVENT_CUT_BONUS));
      setMessages((prev) => [
        ...prev,
        {
          id: uid(),
          role: "assistant",
          text: cut.unlockLine ?? "",
          mood: "shaken",
          model: "이벤트 컷신",
          tier: modelTier,
          delta: EVENT_CUT_BONUS,
          cut: key,
          cutLabel: `EVENT CUT · ${cut.title} · ${price}크레딧 사용`,
        },
      ]);
    },
    [affinity, credits, modelTier, triggerFlash, unlocked],
  );

  /* ── 호감도 문턴에 닿은 이벤트 컷을 알린다 ─────────────── */
  const knownPendingRef = useRef<CutsceneKey[] | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    const known = knownPendingRef.current;
    knownPendingRef.current = pendingEvents;
    if (known === null) return;
    const fresh = pendingEvents.filter((key) => !known.includes(key));
    if (fresh.length === 0) return;
    setMessages((prev) => [
      ...prev,
      ...fresh.map((key) => {
        const cut = CUTSCENES[key];
        return {
          id: uid(),
          role: "system" as const,
          text: `호감도 ${cut.requiredAffinity}%에 닿았습니다. 🔒 이벤트 컷 〈${cut.title}〉이(가) 해금 가능해졌습니다. · ${cut.price}크레딧`,
        };
      }),
    ]);
  }, [pendingEvents, hydrated]);

  /* ── 대화 전송 ──────────────────────────────────────── */
  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || busy) return;

      if (credits < tierInfo.cost) {
        setMessages((prev) => [
          ...prev,
          {
            id: uid(),
            role: "system",
            text: `크레딧이 부족합니다. 잔액 ${credits}크레딧 · ${tierInfo.shortLabel}은 턴당 ${tierInfo.cost}크레딧이 필요합니다. 하단 [데모 초기화]로 30크레딧부터 다시 시작할 수 있습니다.`,
          },
        ]);
        return;
      }

      const userMessage: FeedMessage = { id: uid(), role: "user", text };
      const nextMessages = [...messages, userMessage];
      setMessages(nextMessages);
      setInput("");
      setBusy(true);
      setNotice(null);
      setCredits((value) => value - tierInfo.cost);

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: nextMessages
              .filter((message) => message.role === "user" || message.role === "assistant")
              .map((message) => ({ role: message.role, content: message.text }))
              .slice(-14),
            affinity,
            userNote,
            tier: modelTier,
          }),
        });

        const data: ChatResponse = await response
          .json()
          .catch(() => ({}) as ChatResponse);

        if (!response.ok) throw new Error(data.error || `요청 실패 (${response.status})`);

        const replyText = (data.reply ?? "").trim();
        if (!replyText) throw new Error("빈 응답을 받았습니다.");

        const mood = normalizeMood(data.mood);
        const delta = Number(data.affinityDelta) || 0;
        const mock = Boolean(data.mock);

        setMessages((prev) => [
          ...prev,
          {
            id: uid(),
            role: "assistant",
            text: replyText,
            mood,
            model: data.model ?? tierInfo.model,
            tier: modelTier,
            mock,
            delta,
            lore: Array.isArray(data.matchedLore) ? data.matchedLore : [],
          },
        ]);

        if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
          setSuggestions(data.suggestions);
        } else {
          // 이번 응답에 추천 선택지가 없으면 이전 턴의 선택지를 남기지 않고 호감도 단계 기본값으로 되돌린다.
          setSuggestions(null);
        }
        if (data.notice) setNotice(data.notice);

        setAffinity((value) => clampAffinity(value + delta));
        if (mock) setCredits((value) => Math.min(9999, value + tierInfo.cost));
        setStageCut(mood);
        triggerFlash();
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        setMessages((prev) => [
          ...prev,
          {
            id: uid(),
            role: "system",
            text: `응답을 받지 못했습니다. (${reason}) 사용한 크레딧은 환급했습니다.`,
          },
        ]);
        setCredits((value) => value + tierInfo.cost);
      } finally {
        setBusy(false);
        inputRef.current?.focus();
      }
    },
    [affinity, busy, credits, messages, modelTier, tierInfo, triggerFlash, userNote],
  );

  /* ── 데모 초기화 ────────────────────────────────────── */
  const resetDemo = () => {
    if (!armedReset) {
      setArmedReset(true);
      window.setTimeout(() => setArmedReset(false), 2600);
      return;
    }
    try {
      Object.values(STORAGE).forEach((key) => localStorage.removeItem(key));
    } catch {}
    setMessages([openingMessage()]);
    setAffinity(START_AFFINITY);
    setCredits(START_CREDITS);
    setUnlocked([]);
    setUserNote("");
    setStageCut("cold");
    setNotice(null);
    setSuggestions(null);
    setArmedReset(false);
    triggerFlash();
    if (cloud.userId) void cloud.resetCloud().catch(() => undefined);
  };

  const pickCut = (key: CutsceneKey) => {
    if (!isCutAvailable(key, unlocked)) return;
    setStageCut(key);
    setSheet(null);
  };

  /* ────────────────────────────────────────────────────
   * 렌더
   * ──────────────────────────────────────────────────── */
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[1180px] flex-col bg-ink-bg shadow-[0_0_120px_-40px_#000]">
      {/* ── 상단 바 ─────────────────────────────────── */}
      <header className="z-30 border-b border-white/[0.055] bg-gradient-to-b from-[#161821] to-ink-bg px-3.5 pb-2 pt-2.5 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="h-[22px] w-[22px] shrink-0 rounded-full bg-[radial-gradient(circle_at_34%_28%,#f7c68d,#c2603f_58%,#43242f)] shadow-[0_0_0_1px_rgba(255,255,255,0.16),0_0_0_3px_rgba(242,105,94,0.1)]"
            />
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="whitespace-nowrap text-[13.5px] font-bold tracking-tight">
                {character.name}
              </span>
              <span className="truncate text-[11px] font-medium text-ink-faint">
                · {character.work}
              </span>
            </div>
          </div>

          <div className="ml-auto w-full max-w-[190px] min-w-[64px] flex-1">
            <div className="mb-1 flex items-baseline justify-between text-[10px] font-semibold tracking-[0.05em] text-ink-faint">
              <span>호감도</span>
              <b className="font-mono text-[10.5px] font-medium text-rose">{affinity}%</b>
            </div>
            <div className="h-[5px] overflow-hidden rounded bg-white/[0.08] shadow-[inset_0_1px_1px_rgba(0,0,0,0.5)]">
              <span
                className={`block h-full rounded bg-[linear-gradient(90deg,#a4473a,#f2695e_52%,#f0b26b)] transition-[width] duration-700 ${
                  affinity >= 60 ? "shadow-[0_0_12px_rgba(242,105,94,0.7)]" : ""
                }`}
                style={{ width: `${affinity}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <div className="flex items-baseline gap-1 text-[10px] font-semibold tracking-[0.04em] text-ink-faint">
            <span>크레딧</span>
            <b
              className={`font-mono text-[13.5px] font-medium leading-none ${
                credits < tierInfo.cost ? "text-[#ff8d80]" : "text-amber"
              }`}
            >
              {credits}
            </b>
          </div>

          <div
            className="flex rounded-full border border-white/[0.055] bg-white/[0.045] p-0.5"
            role="group"
            aria-label="모델 등급"
          >
            {(Object.keys(MODEL_TIERS) as ModelTier[]).map((key) => {
              const info = MODEL_TIERS[key];
              const active = modelTier === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setModelTier(key)}
                  aria-pressed={active}
                  title={info.note}
                  className={`whitespace-nowrap rounded-full px-2 py-[5px] text-[9.5px] font-semibold transition ${
                    active
                      ? "bg-rose/20 text-rose-soft shadow-[inset_0_0_0_1px_rgba(242,105,94,0.45)]"
                      : "text-ink-faint hover:text-ink-dim"
                  }`}
                >
                  {info.shortLabel} · {info.cost}크레딧
                </button>
              );
            })}
          </div>

          <div className="ml-auto flex min-w-0 items-center gap-2">
            <span className="hidden truncate font-mono text-[9.5px] tracking-wide text-ink-faint sm:inline">
              {affinityTier.label} · {affinityTier.min}–{affinityTier.max}%
            </span>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              aria-label={cloud.email ? "계정 저장 설정" : "로그인 · 저장"}
              className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-[5px] text-[9.5px] font-semibold tracking-tight transition ${
                cloud.email
                  ? "border-[#7fd6a8]/35 bg-[#7fd6a8]/[0.10] text-[#a9e8c6] hover:bg-[#7fd6a8]/[0.16]"
                  : "border-white/[0.12] bg-white/[0.05] text-ink-dim hover:border-white/25 hover:text-ink-text"
              }`}
            >
              <span aria-hidden="true" className="text-[9px]">
                {cloud.email ? "☁" : "🔐"}
              </span>
              {cloud.email ? "저장됨" : "로그인 · 저장"}
            </button>
          </div>
        </div>
      </header>

      {notice && (
        <div className="flex items-start gap-2 border-b border-white/[0.055] bg-[#12141b] px-3.5 py-2 lg:px-6">
          <p className="flex-1 text-[11px] leading-relaxed text-[#f6cfc9]">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="안내 닫기"
            className="mt-0.5 shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-ink-dim"
          >
            ✕
          </button>
        </div>
      )}

      {cloud.error && (
        <div className="flex items-start gap-2 border-b border-rose/25 bg-[#1b1214] px-3.5 py-2 lg:px-6">
          <p className="flex-1 text-[11px] leading-relaxed text-[#f6cfc9]">☁ {cloud.error}</p>
          {cloud.userId && (
            <button
              type="button"
              onClick={cloud.retry}
              className="mt-0.5 shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-ink-text"
            >
              다시 시도
            </button>
          )}
          <button
            type="button"
            onClick={cloud.dismissError}
            aria-label="저장 오류 닫기"
            className="mt-0.5 shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-ink-dim"
          >
            ✕
          </button>
        </div>
      )}

      <main className="flex flex-1 flex-col lg:flex-row">
        {/* ── 컷신 무대 ─────────────────────────────── */}
        <section
          aria-label="컷신 무대"
          className="sticky top-0 z-20 bg-gradient-to-b from-[#07080b] via-[#07080b] to-transparent px-2.5 pb-2 pt-2.5 lg:static lg:w-[44%] lg:max-w-[520px] lg:shrink-0 lg:px-5 lg:pt-5"
        >
          <div className="lg:sticky lg:top-5">
            <div className="relative h-[36vh] max-h-[340px] min-h-[200px] w-full overflow-hidden rounded-xl border border-white/10 bg-[#08090d] shadow-[0_22px_48px_-30px_#000,inset_0_0_0_1px_rgba(0,0,0,0.6)] lg:aspect-[3/4] lg:h-auto lg:max-h-none">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={stageCut}
                src={currentCut.src}
                alt={`${character.name} · ${currentCut.title}`}
                className="absolute inset-0 h-full w-full animate-fadein object-cover object-[50%_16%]"
              />
              <div className="stage-vig pointer-events-none absolute inset-0" />

              <span className="absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded border border-white/15 bg-[#0a0b0f]/60 px-1.5 py-1 font-mono text-[9px] tracking-wide text-[#f6ebe6] backdrop-blur">
                <i
                  aria-hidden="true"
                  className="h-[5px] w-[5px] rounded-full bg-rose shadow-[0_0_9px_#f2695e]"
                />
                {currentCut.tag}
              </span>

              <span className="absolute bottom-2 left-2.5 font-mono text-[8.5px] uppercase tracking-[0.08em] text-white/45">
                {currentCut.label}
              </span>

              {flashKey > 0 && (
                <div
                  key={flashKey}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10 animate-flash bg-[radial-gradient(circle_at_50%_44%,rgba(255,255,255,0.96),rgba(242,105,94,0.55)_38%,transparent_74%)]"
                />
              )}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2 px-0.5 lg:mt-3">
              <p className="min-w-0 truncate text-[11px] text-ink-faint">
                <span className="text-ink-dim">{currentCut.title}</span> · {currentCut.note}
              </p>
              <button
                type="button"
                onClick={() => setSheet("album")}
                className="shrink-0 rounded-md border border-white/[0.08] px-2 py-1 font-mono text-[9px] tracking-wide text-ink-dim transition hover:border-white/20 hover:text-ink-text"
              >
                컷신 앨범
              </button>
            </div>
          </div>
        </section>

        {/* ── 대화 ─────────────────────────────────── */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:border-l lg:border-white/[0.055]">
          <div
            aria-live="polite"
            aria-label="대화 내용"
            className="flex-1 px-3.5 pb-3 pt-1 lg:px-6 lg:pt-5"
          >
            <div className="mx-auto flex max-w-[600px] flex-col gap-3">
              {messages.map((message) => (
                <MessageBubble key={message.id} message={message} />
              ))}

              {busy && (
                <div className="flex animate-rise items-center gap-1 rounded-[14px] rounded-tl-[4px] border border-white/[0.055] bg-[#1a1d26] px-3 py-2.5 w-max">
                  <i className="h-[5px] w-[5px] animate-dot rounded-full bg-ink-faint" />
                  <i className="h-[5px] w-[5px] animate-dot rounded-full bg-ink-faint [animation-delay:0.15s]" />
                  <i className="h-[5px] w-[5px] animate-dot rounded-full bg-ink-faint [animation-delay:0.3s]" />
                </div>
              )}

              {pendingEvents.map((key) => {
                const cut = CUTSCENES[key];
                const price = cut.price ?? 0;
                const affordable = credits >= price;
                return (
                  <div
                    key={key}
                    className={`relative isolate animate-rise overflow-hidden rounded-[11px] border border-white/[0.12] bg-ink-sunken shadow-[0_26px_52px_-34px_#000] ${
                      lockShake === key ? "animate-shake" : ""
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 scale-[1.16] bg-cover bg-center blur-[11px] brightness-[0.4] saturate-[0.85]"
                      style={{
                        backgroundImage: `url(${cut.src})`,
                        backgroundPosition: "50% 18%",
                      }}
                    />
                    <div className="relative flex flex-col items-start gap-1.5 bg-[linear-gradient(180deg,rgba(8,9,13,0.3),rgba(8,9,13,0.87))] p-3.5">
                      <span className="rounded-sm border border-rose/50 bg-rose/15 px-1.5 py-[3px] font-mono text-[8.5px] tracking-[0.14em] text-[#ffd8d0]">
                        LOCKED CUT · {price} CREDITS
                      </span>
                      <h3 className="mt-1 text-[15.5px] font-bold tracking-tight text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.8)]">
                        🔒 {cut.title}
                      </h3>
                      <p className="text-[11.5px] leading-relaxed text-[#c6c0c0]">
                        {cut.note} · {price}크레딧
                      </p>
                      <button
                        type="button"
                        onClick={() => unlockEvent(key)}
                        className={`mt-2.5 rounded-[9px] px-4 py-2.5 text-[12.5px] font-bold tracking-tight text-white transition active:translate-y-px ${
                          affordable
                            ? "bg-[linear-gradient(135deg,#f2695e,#cf443b)] shadow-[0_14px_28px_-14px_rgba(242,105,94,0.85),inset_0_1px_0_rgba(255,255,255,0.24)]"
                            : "bg-[linear-gradient(135deg,#3a3d49,#2a2d37)] text-[#c9c4c4]"
                        }`}
                      >
                        {affordable
                          ? `${price} 크레딧으로 해금`
                          : `크레딧 부족 · 잔액 ${credits}`}
                      </button>
                    </div>
                  </div>
                );
              })}

              {nextLockedCut && (
                <p className="animate-rise px-1 font-mono text-[9px] tracking-[0.05em] text-ink-faint">
                  다음 이벤트 컷 · 〈{nextLockedCut.title}〉 호감도 {nextLockedCut.requiredAffinity}%
                  (현재 {affinity}%) · {nextLockedCut.price}크레딧
                </p>
              )}

              <div ref={feedEndRef} className="h-px w-full" />
            </div>
          </div>

          {/* ── 입력 · 도크 ──────────────────────────── */}
          <div className="sticky bottom-0 z-30 border-t border-white/[0.055] bg-[linear-gradient(180deg,rgba(14,15,20,0.2),rgba(14,15,20,0.96)_24%,#0e0f14)] px-3.5 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2 lg:px-6">
            <div className="mx-auto w-full max-w-[600px]">
              <div className="hide-scrollbar flex gap-1.5 overflow-x-auto pb-2 pt-0.5">
                {chipList.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => void send(suggestion)}
                    disabled={busy}
                    className="shrink-0 whitespace-nowrap rounded-full border border-white/[0.09] bg-white/[0.05] px-2.5 py-[7px] text-[11.5px] font-medium tracking-tight text-[#ded8d2] transition active:scale-[0.97] active:border-rose/40 active:bg-rose/15 disabled:opacity-50"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void send(input);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  maxLength={500}
                  placeholder="하고 싶은 말을 입력…"
                  aria-label="대사 입력"
                  autoComplete="off"
                  enterKeyHint="send"
                  className="min-w-0 flex-1 rounded-[11px] border border-white/[0.09] bg-[#15171f] px-3 py-2.5 text-[16px] text-ink-text outline-none transition placeholder:text-[13px] placeholder:text-[#5f5b68] focus:border-rose/50 focus:bg-[#181b24]"
                />
                <button
                  type="submit"
                  aria-label="보내기"
                  disabled={busy || !input.trim()}
                  className="h-[42px] w-[46px] shrink-0 rounded-[11px] bg-[linear-gradient(135deg,#f2695e,#d0483f)] text-[17px] font-bold leading-none text-white shadow-[0_12px_24px_-14px_rgba(242,105,94,0.9),inset_0_1px_0_rgba(255,255,255,0.22)] transition active:translate-y-px disabled:opacity-60"
                >
                  ↑
                </button>
              </form>

              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setSheet("note")}
                  className="flex-1 truncate rounded-[9px] border border-white/[0.055] px-1 py-2 text-[10.5px] font-semibold tracking-tight text-ink-dim transition hover:bg-white/[0.05] hover:text-ink-text"
                >
                  유저노트
                </button>
                <button
                  type="button"
                  onClick={() => setSheet("album")}
                  className="flex-1 truncate rounded-[9px] border border-white/[0.055] px-1 py-2 text-[10.5px] font-semibold tracking-tight text-ink-dim transition hover:bg-white/[0.05] hover:text-ink-text"
                >
                  컷신 앨범
                </button>
                <button
                  type="button"
                  onClick={resetDemo}
                  className={`flex-1 truncate rounded-[9px] border px-1 py-2 text-[10.5px] font-semibold tracking-tight transition ${
                    armedReset
                      ? "border-rose/60 bg-rose/25 text-white"
                      : "border-rose/25 text-[#e79b94] hover:bg-rose/10"
                  }`}
                >
                  {armedReset ? "정말 초기화?" : "데모 초기화"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* ── 시트 (유저노트 · 앨범) ──────────────────── */}
      {sheet !== null && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-[#04050a]/70 backdrop-blur-sm lg:items-stretch lg:justify-end"
          onClick={() => setSheet(null)}
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={sheet === "note" ? "유저노트" : "컷신 앨범"}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[82dvh] w-full animate-rise overflow-y-auto rounded-t-2xl border-t border-white/[0.13] bg-[#12141b] p-4 pb-[calc(16px+env(safe-area-inset-bottom))] shadow-[0_-24px_64px_-24px_#000] lg:max-h-none lg:h-full lg:w-[520px] lg:rounded-none lg:border-l lg:border-t-0 lg:p-5"
          >
            <div className="mb-2.5 flex items-start justify-between gap-2.5">
              <div>
                <h2 className="text-[15px] font-bold tracking-tight">
                  {sheet === "note" ? (
                    <>
                      유저노트{" "}
                      {noteSaved && (
                        <span className="ml-1 font-mono text-[8.5px] tracking-[0.08em] text-[#7fd6a8]">
                          저장됨
                        </span>
                      )}
                    </>
                  ) : (
                    "컷신 앨범"
                  )}
                </h2>
                <p className="mt-0.5 font-mono text-[8.5px] tracking-[0.1em] text-ink-faint">
                  {sheet === "note"
                    ? cloud.email
                      ? "USER MEMORY · 계정에 저장"
                      : "USER MEMORY · 이 브라우저에 저장"
                    : `CUT LIBRARY · ${CUT_ORDER.length} CUTS`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSheet(null)}
                aria-label="닫기"
                className="h-[26px] w-[26px] shrink-0 rounded-full bg-white/[0.06] text-[13px] leading-none text-ink-dim"
              >
                ✕
              </button>
            </div>

            {sheet === "note" ? (
              <>
                <textarea
                  value={userNote}
                  onChange={(event) => setUserNote(event.target.value)}
                  spellCheck={false}
                  placeholder={"캐릭터가 다음 턴에도 기억했으면 하는 것 —\n예: 나는 내의원 의녀다. 이름은 '하연'. 대군의 밀서 이야기는 아직 비밀."}
                  className="min-h-[140px] w-full resize-y rounded-[10px] border border-white/10 bg-[#0c0d12] p-3 text-[13px] leading-[1.85] text-ink-text outline-none placeholder:text-[#55515e] focus:border-amber/40"
                  style={{ fontFamily: '"Noto Serif KR", Hahmlet, Georgia, serif' }}
                />
                <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
                  여기 적은 내용은 <b className="text-ink-dim">유저노트</b>로 매 요청의 시스템
                  프롬프트에 주입됩니다. 이름·관계·금지 소재를 넣어 두면 대사에 반영되고,{" "}
                  {cloud.email ? "로그인한 계정에 저장됩니다." : "이 브라우저(localStorage)에 저장됩니다."}
                </p>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {CUT_ORDER.map((key) => {
                    const cut = CUTSCENES[key];
                    const locked = !isCutAvailable(key, unlocked);
                    const active = stageCut === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => pickCut(key)}
                        className={`relative aspect-[3/4] overflow-hidden rounded-[9px] border bg-[#08090d] text-left transition ${
                          active ? "border-rose/45" : "border-white/10"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cut.src}
                          alt={cut.title}
                          className={`h-full w-full object-cover ${
                            locked ? "blur-[8px] brightness-[0.38] saturate-[0.8]" : ""
                          }`}
                        />
                        <span className="absolute left-1.5 top-1.5 rounded-sm bg-[#08090d]/60 px-1 py-0.5 font-mono text-[7.5px] tracking-[0.06em] text-white/60">
                          {cut.tag}
                        </span>
                        {locked && (
                          <span className="absolute right-1.5 top-1.5 text-[12px] opacity-90">🔒</span>
                        )}
                        <span className="absolute inset-x-0 bottom-0 bg-[linear-gradient(180deg,transparent,rgba(5,6,9,0.94))] px-1.5 pb-1.5 pt-4 text-[10px] leading-snug text-[#eee9e2]">
                          {cut.title}
                          <em className="mt-0.5 block font-mono text-[8px] not-italic tracking-[0.08em] text-ink-faint">
                            {locked
                              ? `미해금 · 호감도 ${cut.requiredAffinity}% · ${cut.price}크레딧`
                              : active
                                ? "무대에 표시 중"
                                : "수집됨 · " + cut.note}
                          </em>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2.5 border-t border-white/[0.055] pt-2 text-[10.5px] leading-relaxed text-ink-faint">
                  {unlockedEventCount >= EVENT_CUT_ORDER.length
                    ? "모든 이벤트 컷이 해금되었습니다. 컷을 누르면 무대에 다시 띄웁니다."
                    : `이벤트 컷 ${EVENT_CUT_ORDER.length}종 중 ${unlockedEventCount}종 해금. 호감도 ${EVENT_CUT_ORDER.map(
                        (key) => `${CUTSCENES[key].requiredAffinity}%`,
                      ).join(" · ")}에 닿으면 채팅창에 잠금 카드가 나타나고, ${EVENT_CUT_ORDER.map(
                        (key) => `${CUTSCENES[key].price}크레딧`,
                      ).join(" · ")}으로 해금합니다.`}
                </p>
              </>
            )}
          </section>
        </div>
      )}

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        configured={cloud.configured}
        email={cloud.email}
        status={cloud.status}
        onSendMagicLink={cloud.sendMagicLink}
        onGoogle={cloud.signInWithGoogle}
        onSignOut={cloud.signOut}
      />
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
 * 메시지 렌더러 (지문 / 대사 / 시스템)
 * ──────────────────────────────────────────────────────────── */

function MessageBubble({ message }: { message: FeedMessage }) {
  if (message.role === "system") {
    return (
      <p className="sys-note animate-rise max-w-[560px]">{message.text}</p>
    );
  }

  if (message.role === "user") {
    return (
      <div className="flex animate-rise justify-end">
        <div className="bubble bubble-me">{message.text}</div>
      </div>
    );
  }

  const lines = parseScene(message.text);
  const tierLabel = message.tier ? MODEL_TIERS[message.tier].shortLabel : null;

  return (
    <div className="animate-rise space-y-2">
      {lines.map((line, index) =>
        line.kind === "narration" ? (
          <p key={`${message.id}-n-${index}`} className="narration">
            {line.text}
          </p>
        ) : (
          <div key={`${message.id}-d-${index}`} className="flex">
            <div className="bubble">{line.text}</div>
          </div>
        ),
      )}

      {message.cut && (
        <figure className="relative overflow-hidden rounded-[11px] border border-amber/30 shadow-[0_26px_56px_-34px_#000]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={CUTSCENES[message.cut].src}
            alt={CUTSCENES[message.cut].title}
            className="block w-full"
          />
          <figcaption className="absolute inset-x-0 bottom-0 bg-[linear-gradient(180deg,transparent,rgba(5,6,9,0.9))] px-3 pb-2.5 pt-5 font-mono text-[9px] tracking-[0.1em] text-[#f4e3d0]">
            {message.cutLabel ?? `EVENT CUT · ${CUTSCENES[message.cut].title}`}
          </figcaption>
        </figure>
      )}

      {(tierLabel || (typeof message.delta === "number" && message.delta > 0) || message.mock) && (
        <div className="flex flex-wrap gap-2 pl-0.5 font-mono text-[8.5px] tracking-[0.04em] text-ink-faint">
          {tierLabel && (
            <span>
              {tierLabel} · {MODEL_TIERS[message.tier as ModelTier].cost}크레딧
            </span>
          )}
          {typeof message.delta === "number" && message.delta > 0 && (
            <span className="text-[#f0a9a2]">호감도 +{message.delta}</span>
          )}
          {message.lore && message.lore.length > 0 && <span>로어 {message.lore.join(" · ")}</span>}
          {message.mock && <span className="text-amber">데모 응답 · 크레딧 미차감</span>}
        </div>
      )}
    </div>
  );
}
