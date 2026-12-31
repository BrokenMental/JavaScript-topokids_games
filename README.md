# topokids_games

토포키즈 친구들과 함께하는 모바일 게임 두 가지입니다. 참가자는 공용 QR로 게임을 고르고, 운영자는 한 화면에서 게임별 입장과 참여 기록을 관리합니다.

[게임 선택 화면 열기](https://game.topokids.workers.dev/) · [인쇄용 QR](images/game-qr.png) · [운영 안내](docs/knowledge/booth-admin.md) · [진행 상태](TODO.md#두-게임의-다음-작업)

| 게임 | 플레이 방법 | 기록 |
| --- | --- | --- |
| [캐릭터 찾기](docs/find.md) `/find/` | 3초 동안 힌트를 보고 5초 안에 정답을 고릅니다. 총 5라운드입니다. | 정답을 고른 시간만 합산합니다. 결과와 통과 시각을 같은 브라우저에서 다시 볼 수 있습니다. |
| [별빛 달리기](docs/runner.md) `/runner/` | 화면을 눌러 장애물을 뛰어넘습니다. 50m부터 2단 점프가 가능하고 200m마다 주자가 바뀝니다. | 거리와 개인 순위는 기기에 저장합니다. 서버에는 입장과 실제 탈락 여부를 기록합니다. |

## 로컬 테스트

저장소 루트에서 실행하고 [게임 선택 화면](http://127.0.0.1:8000/)을 엽니다. 두 게임 모두 참가 코드 없이 열립니다. 정적 서버는 저장소 전체를 제공하므로 본인 컴퓨터에서만 사용하세요.

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

<details>
<summary><strong>관리자와 참가 코드까지 시험하기</strong> · Node.js 24.2 이상</summary>

```powershell
node tools/local-admin.mjs
```

1. [로컬 관리자](http://127.0.0.1:8787/admin)에서 터미널에 표시된 최초 설정 키로 테스트용 비밀번호를 등록합니다.
2. 상단 **게임 접속**에서 시험할 게임을 켭니다. 초기에는 캐릭터 찾기만 열립니다.
3. **관리할 게임**에서 해당 탭을 골라 **코드 발급**을 누릅니다. [로컬 게임 선택 화면](http://127.0.0.1:8787/)에서 같은 게임을 골라 5분 안에 4자리 코드를 입력합니다.

서버를 종료하면 메모리 SQLite의 기록과 관리자 설정이 사라집니다. 브라우저에 저장된 게임 결과는 남습니다. **로컬 화면의 QR도 운영 주소로 연결됩니다.**

</details>

<details>
<summary><strong>자동 테스트와 모바일 확인 항목</strong></summary>

```powershell
node --test --test-isolation=none test/assets.test.mjs test/runner.test.mjs test/worker.test.mjs
```

- 480px 이하 세로 화면에서 카드 간격, 점프 조작, 코드 입력과 결과 화면을 확인합니다.
- 캐릭터 찾기에서 일반 보기 수가 9 → 12 → 15 → 20 → 25장인지, 이미지가 부족하면 글자 보기가 나오는지 확인합니다. 새로고침 후 진행 시간과 결과 복원도 확인합니다.
- 별빛 달리기에서 일시 정지 후 이어 달리기와 새 판을 구분하고 종료 후 [기록 복원](docs/runner.md#설정과-검증)을 확인합니다.

</details>

## 현장 운영

참가자 화면의 **입장 1번**을 관리자 **참여 내역**에서 해당 게임과 입장 날짜에 맞춰 대조하세요. 두 게임 모두 한국 시각 자정부터 실제 입장 순서대로 각각 1번부터 시작합니다. 입장할 때 입력하는 4자리 참가 코드와 구분하세요. [기기·브라우저 정보 읽기](docs/knowledge/booth-admin.md#입장-번호와-접속-환경)

<details>
<summary><strong>공용 QR과 참가 코드 사용하기</strong></summary>

### 게임 접속 QR

[공용 QR](images/game-qr.png)은 게임 선택 화면(`/`)을 엽니다. 참가 코드는 포함하지 않습니다. 인쇄 전에 휴대폰으로 주소를 확인하고 흰 여백을 유지하세요.

- 관리자는 `/admin`의 **참여 관리**와 **상세 통계** 탭 모두에서 상단 **게임 접속**으로 각 게임을 열거나 닫습니다. 선택 화면에서 **새로고침**을 누르면 변경이 반영됩니다. 닫힌 게임은 새 입장만 막고 진행 중인 판은 유지합니다.
- **수동 발급**은 게임별로 한 번에 1~10개씩 가능합니다. 4자리 코드는 발급 후 5분 안에 해당 게임에서 한 번만 쓸 수 있습니다.
- **코드 자동 발급**을 켜면 새 판을 시작할 때 코드를 발급해 바로 사용합니다. 게임마다 허용 시간을 따로 정합니다. **코드 없이 입장**은 캐릭터 찾기에서만 선택할 수 있습니다.

[관리자 화면별 사용법](docs/knowledge/booth-admin.md#4-배포-후-확인과-현장-사용) · [두 게임의 입장 정책](docs/game-operations-plan.md)

</details>

<details>
<summary><strong>결과 저장, 재도전과 공용 기기 초기화</strong></summary>

- **캐릭터 찾기**에서 상품을 지급하기 전에 서버의 참여 내역과 결과를 대조합니다. 탈락 후 [관리자가 재시작을 허용](docs/knowledge/booth-admin.md#세션-확인과-재시작)하면 같은 브라우저에서 5분 안에 한 번 다시 시작할 수 있습니다.
- 다음 참가자에게 기기를 넘길 때는 **저장 완료를 확인한 뒤** 결과 제목을 **10초 안에 10번** 누릅니다. 해당 브라우저의 결과만 지웁니다.
- **별빛 달리기**는 새 판마다 새 코드가 필요합니다. 일시 정지한 판을 이어 달릴 때는 코드를 다시 쓰지 않습니다.

### 무료 한도와 장애 대응

[1,000판 모의 행사](docs/game-operations-plan.md#무료-한도-추산)의 추산과 실제 계정 사용량을 대조하세요. 서버 장애 중에는 신규 입장과 코드 발급이 중단되지만 이미 시작한 판은 마칠 수 있습니다.

캐릭터 찾기에 **저장 미확인**이 보이면 기기 기록을 지우지 말고 연결이 돌아온 뒤 **다시 저장**을 누르세요. 달리기 탈락 전송이 끊기면 재시도할 수 있도록 탭을 열어 두세요.

</details>

## 개발과 배포

<details>
<summary><strong>화면 구성과 캐릭터 이미지 바꾸기</strong></summary>

[게임 선택](index.html), [캐릭터 찾기](find/index.html), [별빛 달리기](runner/index.html)는 각각 HTML 한 파일에 화면과 동작을 담습니다. 별도 빌드나 외부 라이브러리가 필요 없습니다.

### 캐릭터 추가와 교체

1. 캐릭터 찾기용 그림을 `images/<캐릭터 이름>/character.webp`로 저장합니다. 원본은 Git에서 제외하는 `originals/`에 보관합니다.
2. `find/index.html`의 `GAME_CONFIG.characters`에 폴더명과 같은 이름으로 [힌트 좌표](docs/find.md#캐릭터-추가와-교체)를 등록합니다.
3. 그림을 교체하면 참조하는 경로의 `?v=` 값을 올립니다. [달리기용 그림](docs/runner.md#실행)은 `runner/images/`에서 따로 관리합니다.

</details>

<details>
<summary><strong>Cloudflare D1 준비와 GitHub 자동 배포 확인하기</strong></summary>

### Cloudflare D1 참여 기록 준비

[Worker](worker.mjs)는 [Wrangler 설정](wrangler.jsonc)의 `DB` 바인딩을 사용합니다. 기존 DB를 백업하고 [D1 준비 절차](docs/knowledge/booth-admin.md#1-d1-준비)에 따라 [마이그레이션](migrations/)을 [0010](migrations/0010_daily_entry.sql)까지 확인하세요. 접속 환경 또는 입장 번호 열이 빠지면 입장과 관리자 목록 조회가 실패합니다. 이미 있는 열을 다시 추가하지 마세요.

### 현재 배포 방식

1. 푸시 전 [GitHub 저장소](https://github.com/BrokenMental/JavaScript-topokids_games)와 Cloudflare Workers Builds의 연결을 확인합니다. 대상은 `main` 브랜치와 기존 Worker `game`, 배포 명령은 `npx wrangler deploy`입니다.
2. **문서 변경도 자동 배포를 시작할 수 있습니다.** [정적 자산 허용 목록](.assetsignore)과 배포할 커밋을 확인합니다.
3. 배포 후 해당 커밋의 Workers Builds 결과와 [운영 점검 항목](docs/knowledge/booth-admin.md#4-배포-후-확인과-현장-사용)을 확인합니다.

</details>

**민감정보 관리** · API 토큰, 관리자 비밀번호, 최초 설정·복구 키와 참가 기록을 코드, 문서, 캡처에 남기지 마세요. 환경 파일과 로컬 DB는 [Git 제외 규칙](.gitignore)을 적용하고 커밋 전 변경 목록을 확인하세요.
