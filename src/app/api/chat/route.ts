import { NextResponse } from "next/server";
import {
  MODEL_TIERS,
  buildSystemPrompt,
  estimateAffinityDelta,
  matchLorebook,
  mockChatResponse,
  parseMoodTag,
  type ModelTier,
} from "@/lib/character";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** 무료 모델이 혼잡할 때 한 번 더 시도하므로 두 번의 호출을 견딜 시간을 준다. */
export const maxDuration = 60;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

/**
 * 무료 등급(GLM 5.3 free)이 429(무료 한도)·5xx(업스트림 장애)로 막혔을 때
 * 한 번만 갈아타는 예비 무료 모델. 유료 크레딧이 필요 없다.
 * `openrouter/free`는 현재 가용한 무료 모델로 자동 라우팅한다(예: nvidia/nemotron-3-ultra-550b-a55b:free).
 */
const FREE_FALLBACK_MODEL = "openrouter/free";
const FREE_FALLBACK_LABEL = "OpenRouter Free";

/** 1차 호출/2차 호출 각각의 제한 시간(ms). 합계가 maxDuration 안에 들어오게 잡는다. */
const PRIMARY_TIMEOUT_MS = 35_000;
const FALLBACK_TIMEOUT_MS = 22_000;

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequestBody {
  messages?: ChatTurn[];
  affinity?: number;
  userNote?: string;
  tier?: ModelTier;
}

/**
 * 모델별로 받지 않는 샘플링 파라미터. 넘기면 400으로 거절하는 모델이 있다.
 * (예: gemma 계열은 frequency_penalty / presence_penalty를 지원하지 않는다.)
 * `openrouter/free`는 일반 파라미터를 받으므로 현재 오버라이드가 없다.
 */
const MODEL_PARAM_OVERRIDES: Record<string, { penalties?: boolean }> = {};

function buildChatParams(model: string, messages: { role: string; content: string }[]) {
  const withPenalties = MODEL_PARAM_OVERRIDES[model]?.penalties !== false;
  return {
    model,
    messages,
    temperature: 0.95,
    top_p: 0.95,
    // 일부 무료 추론 모델은 추론 토큰을 쓰느라 800에서는 본문(content)이 비어 버린다.
    max_tokens: 1500,
    ...(withPenalties ? { frequency_penalty: 0.3, presence_penalty: 0.2 } : {}),
  };
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

type Attempt =
  | { ok: true; model: string; raw: string; usage: unknown }
  | { ok: false; status: number | null; detail: string };

/** OpenRouter 1회 호출. 실패는 던지지 않고 상태 코드와 함께 돌려준다(재시도 판단용). */
async function callOpenRouter(args: {
  apiKey: string;
  model: string;
  messages: { role: string; content: string }[];
  referer: string;
  timeoutMs: number;
}): Promise<Attempt> {
  try {
    const response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${args.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": args.referer,
        // 헤더 값은 Latin-1만 허용된다. 한글을 넣으면 fetch가 ByteString 변환 오류로 실패한다.
        "X-Title": "Jeokwolya",
      },
      body: JSON.stringify(buildChatParams(args.model, args.messages)),
      signal: AbortSignal.timeout(args.timeoutMs),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      return { ok: false, status: response.status, detail: `OpenRouter ${response.status}: ${detail}` };
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: Record<string, unknown>;
    };
    const raw = data.choices?.[0]?.message?.content ?? "";
    if (!raw.trim()) {
      return { ok: false, status: null, detail: "모델이 빈 응답을 돌려주었습니다." };
    }
    return { ok: true, model: args.model, raw, usage: data.usage ?? null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, status: null, detail: `모델 호출 실패: ${message}` };
  }
}

/** 429(무료 한도 초과)·5xx(업스트림 장애)·응답 없음(타임아웃)일 때만 예비 모델로 넘어간다. */
function shouldTryFallback(attempt: Attempt): boolean {
  if (attempt.ok) return false;
  if (attempt.status === null) return true;
  return attempt.status === 429 || attempt.status >= 500;
}

export async function POST(request: Request) {
  let body: ChatRequestBody;
  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return badRequest("요청 본문을 읽을 수 없습니다.");
  }

  const messages: ChatTurn[] = Array.isArray(body.messages)
    ? body.messages
        .filter(
          (turn): turn is ChatTurn =>
            !!turn &&
            (turn.role === "user" || turn.role === "assistant") &&
            typeof turn.content === "string" &&
            turn.content.trim().length > 0,
        )
        .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 4000) }))
    : [];

  const lastUser = [...messages].reverse().find((turn) => turn.role === "user");
  if (!lastUser) return badRequest("사용자 메시지가 없습니다.");

  const affinity = Math.max(
    0,
    Math.min(100, Number.isFinite(body.affinity) ? Number(body.affinity) : 0),
  );
  const tier: ModelTier = body.tier === "premium" ? "premium" : "basic";
  const model = MODEL_TIERS[tier].model;
  const userNote = typeof body.userNote === "string" ? body.userNote.slice(0, 2000).trim() : "";

  // 최근 사용자 발화 3개까지 훑어 로어북 키워드를 찾는다.
  const recentUserText = messages
    .filter((turn) => turn.role === "user")
    .slice(-3)
    .map((turn) => turn.content)
    .join(" ");
  const lore = matchLorebook(recentUserText);

  const apiKey = process.env.OPENROUTER_API_KEY;

  if (!apiKey) {
    const mock = mockChatResponse({ userText: lastUser.content, affinity, lore });
    return NextResponse.json({
      ...mock,
      model,
      tier,
      mock: true,
      notice:
        "OPENROUTER_API_KEY가 없어 데모 응답으로 답했습니다. .env.local에 키를 넣으면 실제 모델이 답합니다. (크레딧은 차감되지 않습니다)",
    });
  }

  const systemPrompt = buildSystemPrompt({ affinity, userNote, lore });
  const chatMessages = [
    { role: "system" as const, content: systemPrompt },
    ...messages.slice(-14).map((turn) => ({ role: turn.role, content: turn.content })),
  ];
  const referer = request.headers.get("origin") ?? "http://localhost:3000";

  try {
    let attempt = await callOpenRouter({
      apiKey,
      model,
      messages: chatMessages,
      referer,
      timeoutMs: PRIMARY_TIMEOUT_MS,
    });

    let usedModel = model;
    let notice: string | undefined;

    // 무료 등급만 예비 무료 모델로 한 번 더 시도한다. (프리미엄은 유료 크레딧이 있어야 의미가 있다)
    if (tier === "basic" && model !== FREE_FALLBACK_MODEL && shouldTryFallback(attempt)) {
      const firstFailure = attempt.ok ? "" : attempt.detail;
      attempt = await callOpenRouter({
        apiKey,
        model: FREE_FALLBACK_MODEL,
        messages: chatMessages,
        referer,
        timeoutMs: FALLBACK_TIMEOUT_MS,
      });
      if (attempt.ok) {
        usedModel = FREE_FALLBACK_MODEL;
        notice = `무료 모델이 혼잡해 예비 무료 모델(${FREE_FALLBACK_LABEL})로 답했습니다. 잠시 뒤 다시 시도하면 원래 모델로 돌아갑니다.`;
      } else if (firstFailure) {
        // 두 번 다 실패하면 아래 catch로 넘겨 데모 응답으로 대신한다.
        attempt = {
          ok: false,
          status: attempt.status,
          detail: `${firstFailure} / 예비 모델도 실패: ${attempt.detail}`,
        };
      }
    }

    if (!attempt.ok) throw new Error(attempt.detail);

    const parsed = parseMoodTag(attempt.raw);
    const affinityDelta = estimateAffinityDelta({
      userText: lastUser.content,
      reply: parsed.reply,
      mood: parsed.mood,
    });

    return NextResponse.json({
      reply: parsed.reply,
      mood: parsed.mood,
      rawMood: parsed.rawMood,
      affinityDelta,
      matchedLore: lore.map((entry) => entry.id),
      ...(parsed.suggestions.length > 0 ? { suggestions: parsed.suggestions } : {}),
      model: usedModel,
      tier,
      mock: false,
      fallbackFrom: usedModel === model ? null : model,
      usage: attempt.usage ?? null,
      ...(notice ? { notice } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const mock = mockChatResponse({ userText: lastUser.content, affinity, lore });
    return NextResponse.json(
      {
        ...mock,
        model,
        tier,
        mock: true,
        notice: `모델 호출에 실패해 데모 응답으로 대신했습니다. (${message})`,
      },
      { status: 200 },
    );
  }
}
