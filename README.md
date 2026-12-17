# 적월야(赤月夜) · 이헌 — Next.js + OpenRouter 웹앱

> 유폐된 적통 대군 **이헌**과 별궁 의녀의 금기 로맨스.
> 컷신이 붙은 사극 캐릭터 채팅 웹앱 (Next.js 15 App Router · TypeScript · Tailwind CSS · OpenRouter).

---

## 1. 무엇이 들어 있나

| 경로 | 내용 |
| --- | --- |
| `src/lib/character.ts` | 캐릭터 시트 · 시스템 프롬프트 · 로어북 3종 · 호감도 3단계 · 컷신 풀 · 데모 응답 |
| `src/app/api/chat/route.ts` | OpenRouter 호출 · 로어북 주입 · `[mood: ...]` 파싱 · 키 없을 때 데모 응답 |
| `src/app/page.tsx` | 컷신 무대 · 대화 피드 · 모델 등급 토글 · 크레딧/호감도 · 잠금 이벤트 · 유저노트 · 앨범 |
| `src/app/layout.tsx`, `globals.css` | 다크 시네마틱 스타일 · Pretendard / Noto Serif KR |
| `public/cutscenes/` | `cold` · `smirk` · `shaken` · `event_medicine` · `event_pavilion` · `event_rebellion` (3:4 세로 컷신 6장) |

### 게임 규칙

- **호감도 3단계**: 0–30% *서늘한 견제* → 30–60% *위태로운 독대* → 60%+ *금기가 깨진 밤*. 단계마다 시스템 프롬프트의 수위 지침이 바뀝니다.
- **로어북**: 대화에 `별궁` · `약탕` · `거사의 밤`(및 관련 키워드)이 나오면 숨은 설정이 시스템 프롬프트에 자동 주입됩니다.
- **크레딧**: 기본 `Cydonia 24B` 1크레딧 / 프리미엄 `Euryale 70B` 5크레딧. 시작 잔액 30크레딧(브라우저에 저장).
- **이벤트 컷 3종**: 호감도 문턴에 닿으면 채팅창에 잠금 카드가 나타나고, 해금하면 전용 컷신과 해금 대사가 피드에 추가되며 무대에 뜹니다. 해금 상태는 브라우저(localStorage)에 저장되고 `컷신 앨범`에서 다시 봅니다.
  - `은밀한 약시중` — 호감도 35% · 5크레딧
  - `비 내리는 누각` — 호감도 65% · 10크레딧
  - `거사 전날 밤` — 호감도 90% · 15크레딧

---

## 2. 로컬 실행

```bash
cd jeokwolya-app
npm install
cp .env.example .env.local     # OPENROUTER_API_KEY 입력
npm run dev                    # http://localhost:3000
```

**키가 없어도 바로 돕니다.** `OPENROUTER_API_KEY`가 비어 있으면 API 라우트가 데모 응답으로 답하고 크레딧을 차감하지 않습니다. 문체·컷신 전환·잠금 해금 흐름을 키 없이 먼저 확인할 수 있습니다.

### 환경 변수

```env
OPENROUTER_API_KEY=sk-or-v1-...
NEXT_PUBLIC_DEFAULT_MODEL=thedrummer/cydonia-24b-v4.1
NEXT_PUBLIC_PREMIUM_MODEL=sao10k/l3.1-euryale-70b
```

- 키는 `https://openrouter.ai/keys` 에서 발급합니다.
- 모델 ID는 언제든 교체할 수 있습니다. `.env.local` 값을 바꾸고 개발 서버를 다시 켜면 됩니다.

---

## 3. Vercel 배포

1. 이 폴더를 GitHub 저장소로 올립니다.
   ```bash
   git init && git add . && git commit -m "feat: initial Jeokwolya Next.js + OpenRouter app"
   gh repo create jeokwolya-app --private --source=. --remote=origin --push
   ```
2. Vercel → **Add New → Project** → 저장소 선택. Framework는 자동으로 **Next.js**로 잡힙니다. Root Directory는 `jeokwolya-app`(저장소 루트가 아니라면).
3. **Environment Variables**에 `OPENROUTER_API_KEY`를 추가하고 Deploy.
4. 배포 후 모바일에서 열어 컷신 전환·크레딧 차감·이벤트 해금을 확인합니다.

---

## 4. 자주 고치는 곳

| 하고 싶은 것 | 고칠 파일 |
| --- | --- |
| 말투·수위·출력 규격 | `src/lib/character.ts` 의 `buildSystemPrompt()` |
| 로어 설정 추가 | `src/lib/character.ts` 의 `LOREBOOK` 배열 |
| 호감도 단계별 지침 | `AFFINITY_TIERS` 의 `instruction` |
| 컷신 교체·추가 | `public/cutscenes/` 에 PNG 넣고 `CUTSCENES` 수정 |
| 모델·크레딧 단가 | `MODEL_TIERS` (그리고 `.env.local`) |
| 잠금 이벤트 조건·가격 | `CUTSCENES.event_*` 의 `requiredAffinity` · `price` (피드 카드·앨범 순서는 `EVENT_CUT_ORDER`) |

---

## 5. 다음 단계 (아직 없음)

- 로그인·서버 저장(Supabase)과 크레딧 실결제(PG)
- 19세 본인인증(PASS/다날) 및 성인물 허용 PG 심사
- 대화 요약 메모리(토큰 절감) · 스트리밍 응답
