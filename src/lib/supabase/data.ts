"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * profiles · messages 테이블 읽기/쓰기.
 * 모든 호출은 로그인 세션(anon key + RLS)으로 본인 행에만 닿는다.
 */

export interface CloudProfile {
  credits: number;
  affinity: number;
  userNote: string;
  unlockedCuts: string[];
  updatedAt: string | null;
}

export interface CloudMessage {
  id: string;
  role: string;
  content: string;
  mood: string | null;
}

export interface CloudState {
  profile: CloudProfile | null;
  messages: CloudMessage[];
}

export interface ProfileInput {
  credits: number;
  affinity: number;
  userNote: string;
  unlockedCuts: string[];
}

export interface MessageInput {
  role: string;
  content: string;
  mood?: string | null;
}

export const MAX_REMOTE_MESSAGES = 40;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function cleanCuts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((key): key is string => typeof key === "string" && key.trim().length > 0 && key.length <= 40)
    .slice(0, 50);
}

/** 화면 상태 → DB에 넣을 안전한 값 */
export function toProfileRow(userId: string, input: ProfileInput) {
  return {
    id: userId,
    credits: clampInt(input.credits, 0, 9999, 30),
    affinity: clampInt(input.affinity, 0, 100, 8),
    user_note: typeof input.userNote === "string" ? input.userNote.slice(0, 4000) : "",
    unlocked_cuts: cleanCuts(input.unlockedCuts),
  };
}

type ProfileRow = {
  credits: number | null;
  affinity: number | null;
  user_note: string | null;
  unlocked_cuts: string[] | null;
  updated_at: string | null;
};

/** 내 프로필 + 최근 대화 40줄을 읽는다. 프로필이 없으면 null. */
export async function loadCloudState(
  client: SupabaseClient,
  userId: string,
): Promise<CloudState> {
  const [profileResult, messageResult] = await Promise.all([
    client
      .from("profiles")
      .select("credits, affinity, user_note, unlocked_cuts, updated_at")
      .eq("id", userId)
      .maybeSingle(),
    client
      .from("messages")
      .select("id, role, content, mood")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(MAX_REMOTE_MESSAGES),
  ]);

  if (profileResult.error) throw profileResult.error;
  if (messageResult.error) throw messageResult.error;

  const row = (profileResult.data ?? null) as ProfileRow | null;
  const profile: CloudProfile | null = row
    ? {
        credits: clampInt(row.credits, 0, 9999, 30),
        affinity: clampInt(row.affinity, 0, 100, 8),
        userNote: row.user_note ?? "",
        unlockedCuts: cleanCuts(row.unlocked_cuts),
        updatedAt: row.updated_at ?? null,
      }
    : null;

  const messages: CloudMessage[] = ((messageResult.data ?? []) as Array<{
    id: number | string;
    role: string;
    content: string;
    mood: string | null;
  }>)
    .slice()
    .reverse()
    .map((item) => ({
      id: String(item.id),
      role: item.role,
      content: item.content,
      mood: item.mood ?? null,
    }));

  return { profile, messages };
}

/** 크레딧 · 호감도 · 유저노트 · 해금 컷신 저장(없으면 생성). */
export async function saveCloudProfile(
  client: SupabaseClient,
  userId: string,
  input: ProfileInput,
): Promise<void> {
  const { error } = await client
    .from("profiles")
    .upsert(toProfileRow(userId, input), { onConflict: "id" });
  if (error) throw error;
}

/** 새 대화 줄을 덧붙인다. */
export async function appendCloudMessages(
  client: SupabaseClient,
  userId: string,
  characterId: string,
  messages: MessageInput[],
): Promise<void> {
  const rows = messages
    .filter((message) => message && typeof message.content === "string" && message.content.trim().length > 0)
    .filter((message) => message.role === "user" || message.role === "assistant")
    .slice(-40)
    .map((message) => ({
      user_id: userId,
      character_id: characterId,
      role: message.role,
      content: message.content.slice(0, 8000),
      mood: message.mood ?? null,
    }));

  if (rows.length === 0) return;

  const { error } = await client.from("messages").insert(rows);
  if (error) throw error;
}

/** 대화 기록 전체 삭제(데모 초기화). */
export async function clearCloudMessages(
  client: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await client.from("messages").delete().eq("user_id", userId);
  if (error) throw error;
}
