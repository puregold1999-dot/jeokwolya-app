# 적월야(赤月夜) · 이헌 — Next.js + OpenRouter 웹앱

> 유폐된 적통 대군 **이헌**과 별궁 의녀의 금기 로맨스.
> 컷신이 붙은 사극 캐릭터 채팅 웹앱 (Next.js 15 App Router · TypeScript · Tailwind CSS · OpenRouter · Supabase).

---

## 1. 무엇이 들어 있나

| 경로 | 내용 |
| --- | --- |
| `src/lib/character.ts` | 캐릭터 시트 · 시스템 프롬프트 · 로어북 3종 · 호감도 3단계 · 컷신 풀 · 데모 응답 |
| `src/app/api/chat/route.ts` | OpenRouter 호출 · 로어북 주입 · `[mood: ...]` 파싱 · 무료 모델 429/5xx 시 예비 무료 모델 자동 재시도 · 키 없을 때 데모 응답 |
| `src/app/page.tsx` | 컷신 무대 · 대화 피드 · 모델 등급 토글 · 크레딧/호감도 · 잠금 이벤트 · 유저노트 · 앨범 |
| `src/components/AuthModal.tsx` | `로그인 · 저장` 모달 (이메일 매직 링크 + Google) |
| `src/lib/supabase/*` | Supabase 브라우저/서버 클라이언트 · 데이터 읽기·쓰기 · 로그인·저장 훅 |
| `src/app/auth/callback/route.ts` | 매직 링크 · OAuth 공용 콜백 (`?code=` → 세션 교환) |
| `supabase/schema.sql` | `profiles` · `messages` 테이블, RLS 정책, 가입 시 프로필 자동 생성 트리거 |
| `src/app/layout.tsx`, `globals.css` | 다크 시네마틱 스타일 · Pretendard / Noto Serif KR |
| `public/cutscenes/` | `cold` · `smirk` · `shaken` · `event_medicine` · `event_pavilion` · `event_rebellion` (3:4 세로 컷신 6장) |

### 게임 규칙

- **호감도 3단계**: 0–30% *서늘한 견제* → 30–60% *위태로운 독대* → 60%+ *금기가 깨진 밤*. 단계마다 시스템 프롬프트의 수위 지침이 바뀝니다.
- **로어북**: 대화에 `별궁` · `약탕` · `거사의 밤`(및 관련 키워드)이 나오면 숨은 설정이 시스템 프롬프트에 자동 주입됩니다.
- **크레딧**: 기본 `무료 GLM 5.3`(`z-ai/glm-5.3:free`, 실제 과금 0원) 1크레딧 / 프리미엄 `무검열 Euryale 70B` 5크레딧. 시작 잔액 30크레딧. 크레딧은 앱 안에서만 쓰는 소모품이고, OpenRouter 과금과는 별개입니다.
- **이벤트 컷 3종**: 호감도 문턴에 닿으면 채팅창에 잠금 카드가 나타나고, 해금하면 전용 컷신과 해금 대사가 피드에 추가되며 무대에 뜹니다. 해금 상태는 `컷신 앨범`에서 다시 봅니다.
  - `은밀한 약시중` — 호감도 35% · 5크레딧
  - `비 내리는 누각` — 호감도 65% · 10크레딧
  - `거사 전날 밤` — 호감도 90% · 15크레딧
- **저장 위치**: 로그인하면 **계정( Supabase )** 에, 로그인하지 않으면 **이 브라우저(localStorage)** 에 저장됩니다. 어느 쪽이든 플레이는 끊기지 않습니다.

---

## 2. 로컬 실행

```bash
cd jeokwolya-app
npm install
cp .env.example .env.local     # OPENROUTER_API_KEY (선택) + Supabase 값 (선택)
npm run dev                    # http://localhost:3000
```

**키가 없어도 바로 돕니다.** `OPENROUTER_API_KEY`가 비어 있으면 API 라우트가 데모 응답으로 답하고 크레딧을 차감하지 않습니다. `NEXT_PUBLIC_SUPABASE_*`가 비어 있으면 로그인 버튼이 설정 안내만 띄우고, 앱은 localStorage 모드로 100% 동작합니다. 문체·컷신 전환·잠금 해금 흐름을 키 없이 먼저 확인할 수 있습니다.

### 0원으로 시작하기 (권장)

**필요한 환경 변수는 `OPENROUTER_API_KEY` 하나뿐입니다.** 카드 등록이나 충전 없이 `https://openrouter.ai/keys` 에서 키를 발급해 `.env.local`에 넣으면, 기본 등급이 무료 모델 `z-ai/glm-5.3:free` 로 실제 대화를 시작합니다. `NEXT_PUBLIC_DEFAULT_MODEL` 을 따로 넣지 않아도 코드 기본값이 이 모델이라 그대로 동작합니다.

- 무료 모델은 OpenRouter 쪽에서 **분당/일일 요청 한도**가 있습니다. 한도에 걸리거나(HTTP 429) 모델 서버가 잠깐 흔들리면(5xx), 서버가 **자동으로 예비 무료 모델 `openrouter/free`(OpenRouter Free — 현재 가용한 무료 모델로 자동 라우팅)로 한 번 더 시도**합니다. 예비 모델이 답하면 화면 상단에 안내가 짧게 뜨고, 대화는 끊기지 않습니다. 두 번 다 실패하면 데모 응답으로 대신하고 크레딧을 환급합니다.
- 키 자체가 아직 무료 등급만 쓸 수 있는 상태여도 위 동작 덕분에 앱은 항상 답합니다.

### 유료 무검열 모델로 바꾸기 (프리미엄 등급)

1. OpenRouter → **Credits** 에서 **$5 이상** 충전합니다. (OpenRouter는 $5 이상 충전해야 유료 모델 호출이 열립니다. 카드 수수료 약 $0.35 별도)
2. 앱의 등급 토글에서 **`무검열 Euryale 70B`** 를 고르면 `sao10k/l3.1-euryale-70b` 로 호출합니다. 프롬프트가 그대로라 19금 직접 묘사·집요한 몰입이 열립니다.
3. 다른 무검열 모델을 쓰려면 `.env.local` 에 `NEXT_PUBLIC_PREMIUM_MODEL=<openrouter 모델 ID>` 를 넣고 개발 서버를 다시 켜면 됩니다(배포 시에는 재배포).
4. 충전한 크레딧이 바닥나면 유료 모델 호출이 실패하고, 그때는 기본(무료) 등급으로 돌아가 쓰면 됩니다.

### 환경 변수

```env
# 이 키 하나면 무료 모델로 바로 대화됩니다. (기본값 z-ai/glm-5.3:free)
OPENROUTER_API_KEY=sk-or-v1-...

# 아래 둘은 '바꿀 때만' 넣습니다. 비우면 코드 기본값 사용.
# NEXT_PUBLIC_DEFAULT_MODEL=z-ai/glm-5.3:free
# NEXT_PUBLIC_PREMIUM_MODEL=sao10k/l3.1-euryale-70b

NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
```

- OpenRouter 키는 `https://openrouter.ai/keys` 에서 발급합니다.
- 모델 ID는 언제든 교체할 수 있습니다. `.env.local` 값을 바꾸고 개발 서버를 다시 켜면 됩니다.
- Supabase 값은 아래 **4장** 순서대로 만들면 됩니다.

---

## 3. Vercel 배포

1. 이 폴더를 GitHub 저장소로 올립니다.
   ```bash
   git add . && git commit -m "feat: Supabase 로그인 · 서버 저장"
   git push origin main
   ```
2. Vercel → **Add New → Project** → 저장소 선택. Framework는 자동으로 **Next.js**로 잡힙니다. Root Directory는 `jeokwolya-app`(저장소 루트가 아니라면).
3. **Environment Variables**에 `OPENROUTER_API_KEY`(선택)와 `NEXT_PUBLIC_SUPABASE_URL` · `NEXT_PUBLIC_SUPABASE_ANON_KEY`(선택)를 추가하고 Deploy.
4. 배포 후 모바일에서 열어 컷신 전환·크레딧 차감·이벤트 해금을 확인합니다.

---

## 4. 로그인 · 서버 저장 (Supabase) — 3단계

> 이미 배포된 앱도 이 3단계만 하면 로그인 버튼이 살아납니다. Supabase는 무료 플랜으로 충분합니다.

### ① Supabase 프로젝트 만들기

1. https://supabase.com → 로그인 → **New project**.
2. 이름(예: `jeokwolya`), 비밀번호(DB 비밀번호, 따로 보관), 리전(**Northeast Asia (Seoul)** 권장) 선택 → **Create new project** (1~2분).
3. 프로젝트가 열리면 **Project Settings → API** 에서 두 값을 복사해 둡니다.
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public** 키 → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - (`service_role` 키는 절대 브라우저·Vercel public 변수에 넣지 마세요.)

### ② 스키마 붙여넣기

1. Supabase 대시보드 → 왼쪽 **SQL Editor** → **New query**.
2. 이 저장소의 `supabase/schema.sql` **전체**를 복사해 붙여넣고 **Run**.
3. 성공하면 `profiles` · `messages` 테이블, RLS 정책, `on_auth_user_created` 트리거가 한 번에 만들어집니다. (다시 실행해도 안전합니다.)
4. **Table Editor** 에서 두 테이블이 보이는지 확인합니다. **Authentication → Policies** 에 `*_own` 정책 8개가 보이면 정상입니다.

### ③ 환경 변수 넣고 다시 배포

**로컬**
```env
# .env.local
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
```
값을 넣은 뒤 `npm run dev`를 다시 시작합니다.

**Vercel**
1. Vercel 프로젝트 → **Settings → Environment Variables** → 위 두 값을 **Production / Preview / Development** 모두에 추가.
2. **Deployments → 최신 배포 → ⋯ → Redeploy** (env는 재배포해야 반영됩니다).

**로그인 리다이렉트 주소 등록 (한 번만)**
1. Supabase → **Authentication → URL Configuration**.
2. **Site URL**: 운영 도메인 (예: `https://jeokwolya.vercel.app`).
3. **Redirect URLs** 에 아래를 추가:
   - `https://jeokwolya.vercel.app/auth/callback`
   - `http://localhost:3000/auth/callback` (로컬 테스트용)
   - Vercel 프리뷰 도메인을 쓴다면 `https://*-<팀>.vercel.app/auth/callback` 처럼 와일드카드로 추가.

**Google 로그인까지 쓰려면 (선택)**
1. Google Cloud Console → **APIs & Services → OAuth consent screen** 설정 → **Credentials → Create OAuth client ID → Web application**.
2. **Authorized redirect URI** 에 `https://<프로젝트ref>.supabase.co/auth/v1/callback` 을 넣습니다. (우리 앱 주소가 아니라 **Supabase 주소**입니다.)
3. Supabase → **Authentication → Providers → Google** 을 켜고 Client ID / Secret 을 붙여넣고 저장.
4. Google을 켜지 않아도 **이메일 매직 링크** 로그인은 바로 동작합니다.

### 확인 방법

1. 앱 상단의 **`로그인 · 저장`** 버튼 → 이메일을 넣고 **링크 보내기** → 메일함의 링크 클릭 → 앱으로 돌아옵니다.
2. 버튼이 **`☁ 저장됨`** 으로 바뀌면 연결 완료. 대화를 한 턴 보내고 Supabase **Table Editor → messages** 에 행이 쌓이는지 봅니다. `profiles` 의 `credits` · `affinity` 도 함께 갱신됩니다.
3. 다른 기기(또는 시크릿 창)에서 같은 계정으로 로그인하면 크레딧 · 호감도 · 해금 컷신 · 최근 대화 40줄이 그대로 복원됩니다.

### 매직 링크가 안 될 때 (자주 있는 경우)

- **링크를 요청한 그 브라우저에서 열어야 합니다.** Supabase 기본 메일 템플릿은 PKCE 방식이라, 메일 앱이 다른 브라우저(예: 요청은 앱 내 브라우저, 메일은 사파리)로 링크를 열면 `code verifier` 를 찾지 못해 로그인이 완료되지 않습니다. 같은 브라우저에서 다시 요청하거나, 아래처럼 템플릿을 바꿔 두면 어느 브라우저에서 열어도 됩니다.
  - Supabase → **Authentication → Email Templates → Magic Link** 의 링크를
    `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email` 로 교체.
    (이 앱의 콜백은 `token_hash` 방식도 지원합니다.)
- **메일이 안 오면**: Supabase 무료 플랜의 기본 메일 발송 한도(시간당 몇 통)에 걸렸을 수 있습니다. 잠시 뒤 다시 시도하거나 **Authentication → Providers → Email** 에서 SMTP(Resend·Gmail 등)를 연결하세요.
- **`☁ 저장 실패` 가 뜨면**: ① SQL Editor에서 `supabase/schema.sql` 을 실행했는지, ② Vercel env 값을 넣고 **Redeploy** 했는지, ③ Redirect URLs에 `/auth/callback` 주소를 넣었는지 확인하세요. 상단 안내의 **다시 시도** 버튼으로 재연결할 수 있습니다.

### 동작 규칙 (알아 두면 좋은 것)

- **로그인 전에 하던 진행 상황은 잃지 않습니다.** 새 계정으로 처음 로그인하면 그 브라우저의 크레딧 · 호감도 · 해금 컷신 · 대화를 서버로 올립니다.
- **다른 계정으로 로그인하면** 그 계정의 서버 상태가 우선합니다. 앞서 다른 계정으로 쓰던 브라우저 기록이 새 계정으로 올라가지 않습니다.
- **로그아웃하면** 서버에는 그대로 남고, 화면은 다시 localStorage 모드로 돌아갑니다. 같은 계정으로 다시 로그인하면 서버 상태로 복원됩니다.
- **데모 초기화** 버튼은 로그인 상태에서 서버의 대화 기록도 함께 지우고 프로필을 30크레딧 · 호감도 8%로 되돌립니다.
- RLS 덕분에 다른 사용자의 행은 읽지도 쓰지도 못합니다. `anon` 키는 공개되어도 안전한 키입니다.
- 서버 저장이 실패하면 상단에 `☁ 저장 실패` 안내가 뜨고, 앱은 localStorage로 계속 플레이됩니다.

---

## 5. 자주 고치는 곳

| 하고 싶은 것 | 고칠 파일 |
| --- | --- |
| 말투·수위·출력 규격 | `src/lib/character.ts` 의 `buildSystemPrompt()` |
| 로어 설정 추가 | `src/lib/character.ts` 의 `LOREBOOK` 배열 |
| 호감도 단계별 지침 | `AFFINITY_TIERS` 의 `instruction` |
| 컷신 교체·추가 | `public/cutscenes/` 에 PNG 넣고 `CUTSCENES` 수정 |
| 모델·크레딧 단가 | `MODEL_TIERS` (그리고 `.env.local`) |
| 예비 무료 모델(429/5xx 시 재시도) | `src/app/api/chat/route.ts` 의 `FREE_FALLBACK_MODEL` |
| 잠금 이벤트 조건·가격 | `CUTSCENES.event_*` 의 `requiredAffinity` · `price` (피드 카드·앨범 순서는 `EVENT_CUT_ORDER`) |
| 저장 항목·기간 | `supabase/schema.sql`, `src/lib/supabase/data.ts` (`MAX_REMOTE_MESSAGES`) |
| 로그인 화면 문구 | `src/components/AuthModal.tsx` |

---

## 6. 다음 단계 (아직 없음)

- 크레딧 실결제(PG) · 19세 본인인증(PASS/다날) 및 성인물 허용 PG 심사
- 캐릭터 추가(2호 파일럿) 및 캐릭터 선택 화면
- 대화 요약 메모리(토큰 절감) · 스트리밍 응답
