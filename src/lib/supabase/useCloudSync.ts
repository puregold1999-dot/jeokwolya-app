"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "./client";
import { isSupabaseConfigured } from "./config";
import {
  appendCloudMessages,
  clearCloudMessages,
  loadCloudState,
  saveCloudProfile,
  type MessageInput,
} from "./data";

/**
 * Supabase 로그인 · 저장 훅.
 *
 *  - 환경 변수가 없으면 configured=false, status="local" 로 조용히 끝난다.
 *  - 로그인하면 서버(profiles/messages)를 읽어 화면을 복원하고,
 *    이후 크레딧 · 호감도 · 유저노트 · 해금 컷신 · 대화를 서버에 흘려보낸다.
 *  - 로그아웃/미설정이면 아무 것도 하지 않는다 → 페이지가 localStorage 로 계속 동작.
 */

export type CloudStatus = "local" | "connecting" | "synced" | "error";

export type SyncRole = "user" | "assistant" | "system";

export interface SyncMessage {
  id: string;
  role: SyncRole;
  text: string;
  mood?: string | null;
}

export interface RestoredState {
  credits: number;
  affinity: number;
  userNote: string;
  unlockedCuts: string[];
  messages: SyncMessage[];
}

interface UseCloudSyncOptions {
  /** localStorage 하이드레이션이 끝났는지 */
  ready: boolean;
  characterId: string;
  credits: number;
  affinity: number;
  userNote: string;
  unlocked: string[];
  messages: SyncMessage[];
  onRestore: (state: RestoredState) => void;
}

const SAVE_DEBOUNCE_MS = 700;
/** 이 브라우저(localStorage)의 진행 상황이 어느 계정의 것인지 적어 두는 열쇠 */
const LOCAL_OWNER_KEY = "jeokwolya.cloud.owner.v1";

function readLocalOwner(): string | null {
  try {
    return window.localStorage.getItem(LOCAL_OWNER_KEY);
  } catch {
    return null;
  }
}

function writeLocalOwner(userId: string | null): void {
  try {
    if (userId) window.localStorage.setItem(LOCAL_OWNER_KEY, userId);
    else window.localStorage.removeItem(LOCAL_OWNER_KEY);
  } catch {
    /* 저장소를 못 써도 앱은 그대로 동작한다. */
  }
}

function isPersistable(message: SyncMessage): boolean {
  return (
    message.id !== "opening" &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.text === "string" &&
    message.text.trim().length > 0
  );
}

function toInput(message: SyncMessage): MessageInput {
  return { role: message.role, content: message.text, mood: message.mood ?? null };
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return String(error);
}

export function useCloudSync(options: UseCloudSyncOptions) {
  const { ready, characterId, credits, affinity, userNote, unlocked, messages, onRestore } = options;

  const clientRef = useRef<SupabaseClient | null>(null);
  const restoredForRef = useRef<string | null>(null);
  const activeRef = useRef(false);
  const syncedIdsRef = useRef<Set<string>>(new Set());
  const onRestoreRef = useRef(onRestore);
  const snapshotRef = useRef({ credits, affinity, userNote, unlocked, messages });
  const userIdRef = useRef<string | null>(null);

  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [status, setStatus] = useState<CloudStatus>("local");
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  onRestoreRef.current = onRestore;
  snapshotRef.current = { credits, affinity, userNote, unlocked, messages };
  userIdRef.current = userId;

  /* ── 1. 세션 확인 + 콜백 오류 표시 ────────────────────── */
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    clientRef.current = client;

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const authError = params.get("auth_error");
      if (authError) {
        setError(
          authError === "supabase_not_configured"
            ? "로그인 설정(NEXT_PUBLIC_SUPABASE_URL · ANON_KEY)이 비어 있습니다."
            : `로그인에 실패했습니다. (${authError})`,
        );
        const url = new URL(window.location.href);
        url.searchParams.delete("auth_error");
        window.history.replaceState({}, "", url.toString());
      }
    }

    if (!client) {
      setStatus("local");
      return;
    }

    let alive = true;
    setStatus("connecting");

    client.auth
      .getSession()
      .then(({ data }) => {
        if (!alive) return;
        const user = data.session?.user ?? null;
        setUserId(user?.id ?? null);
        setEmail(user?.email ?? null);
        if (!user) setStatus("local");
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(errorText(cause));
        setStatus("error");
      });

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      setUserId(user?.id ?? null);
      setEmail(user?.email ?? null);
      if (!user) {
        activeRef.current = false;
        restoredForRef.current = null;
        syncedIdsRef.current.clear();
        setStatus("local");
      }
    });

    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  /* ── 2. 로그인하면 서버 상태 복원(또는 지금 진행 상황 업로드) ── */
  useEffect(() => {
    if (!ready || !userId) return;
    const client = clientRef.current;
    if (!client) return;
    // 이미 복원을 마친 계정이면 다시 읽지 않는다. (성공한 뒤에만 기록한다 — Strict Mode 재실행 대비)
    if (restoredForRef.current === userId) return;

    const snapshot = snapshotRef.current;
    let alive = true;
    setStatus("connecting");

    (async () => {
      try {
        const remote = await loadCloudState(client, userId);
        if (!alive) return;

        const profile = remote.profile;
        const pristine =
          !profile ||
          (profile.credits === 30 &&
            profile.affinity === 8 &&
            profile.userNote.trim() === "" &&
            profile.unlockedCuts.length === 0 &&
            remote.messages.length === 0);

        // 지금 이 브라우저의 기록이 다른 계정의 것이면(＝ 앞서 다른 계정으로 로그인한 적 있음)
        // 그 기록을 이 계정으로 올리지 않는다.
        const localOwner = readLocalOwner();
        const localBelongsHere = !localOwner || localOwner === userId;

        if (pristine && !localBelongsHere) {
          const blank: RestoredState = {
            credits: 30,
            affinity: 8,
            userNote: "",
            unlockedCuts: [],
            messages: [],
          };
          await saveCloudProfile(client, userId, blank);
          if (!alive) return;
          onRestoreRef.current(blank);
          writeLocalOwner(userId);
          restoredForRef.current = userId;
          activeRef.current = true;
          setStatus("synced");
          return;
        }

        if (pristine) {
          // 새 계정(또는 아직 아무것도 저장되지 않은 계정):
          // 이 브라우저에서 하고 있던 진행 상황을 그대로 올린다.
          const localMessages = snapshot.messages.filter(isPersistable);
          await saveCloudProfile(client, userId, {
            credits: snapshot.credits,
            affinity: snapshot.affinity,
            userNote: snapshot.userNote,
            unlockedCuts: snapshot.unlocked,
          });
          if (localMessages.length > 0) {
            await appendCloudMessages(client, userId, characterId, localMessages.map(toInput));
          }
          localMessages.forEach((message) => syncedIdsRef.current.add(message.id));
          if (!alive) return;
          writeLocalOwner(userId);
          restoredForRef.current = userId;
          activeRef.current = true;
          setStatus("synced");
          return;
        }

        const restored: RestoredState = {
          credits: profile!.credits,
          affinity: profile!.affinity,
          userNote: profile!.userNote,
          unlockedCuts: profile!.unlockedCuts,
          messages: remote.messages.flatMap((message) => {
            if (message.role !== "user" && message.role !== "assistant" && message.role !== "system") {
              return [];
            }
            const role: SyncRole = message.role;
            return [{ id: message.id, role, text: message.content, mood: message.mood }];
          }),
        };

        onRestoreRef.current(restored);
        restored.messages.forEach((message) => syncedIdsRef.current.add(message.id));
        if (!alive) return;
        writeLocalOwner(userId);
        restoredForRef.current = userId;
        activeRef.current = true;
        setStatus("synced");
      } catch (cause) {
        if (!alive) return;
        setError(`서버 저장소를 불러오지 못했습니다. (${errorText(cause)})`);
        setStatus("error");
      }
    })();

    return () => {
      alive = false;
    };
  }, [ready, userId, characterId, retryToken]);

  /* ── 3. 프로필(크레딧 · 호감도 · 유저노트 · 해금 컷신) 저장 ── */
  useEffect(() => {
    if (!ready || !userId) return;
    const client = clientRef.current;
    if (!client || !activeRef.current) return;

    const timer = window.setTimeout(() => {
      saveCloudProfile(client, userId, { credits, affinity, userNote, unlockedCuts: unlocked })
        .then(() => {
          setStatus("synced");
        })
        .catch((cause: unknown) => {
          setError(`진행 상황을 저장하지 못했습니다. (${errorText(cause)})`);
          setStatus("error");
        });
    }, SAVE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [ready, userId, credits, affinity, userNote, unlocked]);

  /* ── 4. 새 대화 줄 저장 ──────────────────────────────── */
  useEffect(() => {
    if (!ready || !userId) return;
    const client = clientRef.current;
    if (!client || !activeRef.current) return;

    const pending = messages.filter(isPersistable).filter((message) => !syncedIdsRef.current.has(message.id));
    if (pending.length === 0) return;

    pending.forEach((message) => syncedIdsRef.current.add(message.id));

    appendCloudMessages(client, userId, characterId, pending.map(toInput)).catch((cause: unknown) => {
      pending.forEach((message) => syncedIdsRef.current.delete(message.id));
      setError(`대화를 저장하지 못했습니다. (${errorText(cause)})`);
      setStatus("error");
    });
  }, [ready, userId, characterId, messages]);

  /* ── 5. 로그인 수단 ──────────────────────────────────── */
  const sendMagicLink = useCallback(async (address: string) => {
    const client = clientRef.current;
    if (!client) throw new Error("Supabase 환경 변수가 설정되어 있지 않습니다.");
    const target = address.trim();
    if (!target) throw new Error("이메일 주소를 입력해 주세요.");

    const { error: cause } = await client.auth.signInWithOtp({
      email: target,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        shouldCreateUser: true,
      },
    });
    if (cause) throw cause;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const client = clientRef.current;
    if (!client) throw new Error("Supabase 환경 변수가 설정되어 있지 않습니다.");

    const { error: cause } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { prompt: "select_account" },
      },
    });
    if (cause) throw cause;
  }, []);

  const signOut = useCallback(async () => {
    const client = clientRef.current;
    activeRef.current = false;
    restoredForRef.current = null;
    syncedIdsRef.current.clear();
    if (client) {
      await client.auth.signOut().catch(() => undefined);
    }
    setUserId(null);
    setEmail(null);
    setStatus("local");
  }, []);

  /** 데모 초기화: 서버에 쌓인 대화를 지우고 프로필을 시작값으로 되돌린다. */
  const resetCloud = useCallback(async () => {
    const client = clientRef.current;
    const currentUserId = userIdRef.current;
    if (!client || !currentUserId) return;

    syncedIdsRef.current.clear();
    await clearCloudMessages(client, currentUserId);
    await saveCloudProfile(client, currentUserId, {
      credits: 30,
      affinity: 8,
      userNote: "",
      unlockedCuts: [],
    });
    writeLocalOwner(currentUserId);
  }, []);

  return {
    configured: isSupabaseConfigured(),
    userId,
    email,
    status,
    error,
    dismissError: useCallback(() => setError(null), []),
    /** 서버에서 다시 읽어 온다(저장 실패 후 재시도). */
    retry: useCallback(() => {
      restoredForRef.current = null;
      setError(null);
      setStatus("connecting");
      setRetryToken((token) => token + 1);
    }, []),
    sendMagicLink,
    signInWithGoogle,
    signOut,
    resetCloud,
  };
}
