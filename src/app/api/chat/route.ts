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

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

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

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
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
  const payload = {
    model,
    messages: [
      { role: "system" as const, content: systemPrompt },
      ...messages.slice(-14).map((turn) => ({ role: turn.role, content: turn.content })),
    ],
    temperature: 0.95,
    top_p: 0.95,
    frequency_penalty: 0.3,
    presence_penalty: 0.2,
    max_tokens: 800,
  };

  try {
    const response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": request.headers.get("origin") ?? "http://localhost:3000",
        "X-Title": "Jeokwolya · 적월야",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(50_000),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`OpenRouter ${response.status}: ${detail.slice(0, 300)}`);
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: Record<string, unknown>;
    };

    const raw = data.choices?.[0]?.message?.content ?? "";
    if (!raw.trim()) throw new Error("모델이 빈 응답을 돌려주었습니다.");

    const parsed = parseMoodTag(raw);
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
      model,
      tier,
      mock: false,
      usage: data.usage ?? null,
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
