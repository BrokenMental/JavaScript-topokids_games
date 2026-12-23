# 부스 관리자 설정과 운영

게임 주소는 `https://game.topokids.workers.dev/`, 관리자 주소는 같은 호스트의 `/admin`입니다. 설정은 Cloudflare 대시보드에서 합니다. 이 저장소에는 관리자 비밀번호를 적지 않습니다.

## 1. D1 준비

1. 게임과 같은 계정의 [D1 관리 화면](https://dash.cloudflare.com/?to=/:account/workers/d1)에서 이미 만든 **game-db**를 선택하세요. 개요의 Database ID가 [설정](../../wrangler.jsonc)의 `database_id`와 같은지 확인하세요. DB를 더 만들 필요가 없습니다.
2. **Console**에서 [최신 SQL 파일](../../migrations/0001_game_visits.sql)의 전체 내용을 붙여 넣고 **Execute**를 누르세요. 여러 문장을 한 번에 받지 않는 화면이면 세미콜론 단위로 위에서부터 실행하세요. 빈 DB이거나 이전에 참가 코드 발급용 테이블을 만든 DB라면 같은 파일을 실행해도 기존 기록을 보존하며 관리자용 테이블 세 개를 추가합니다. 예전 `game_visits`가 있으면 먼저 `PRAGMA table_info(game_visits);`로 확인하세요. `code`나 `prize_at`이 없는 구형 테이블은 이 파일로 변환되지 않습니다. 삭제하지 말고 별도 이전을 준비하세요.
3. 아래 쿼리를 실행하세요. 새 DB의 결과는 순서대로 **1, 0, 0, 1, 0, 0**입니다. 설정 행의 임의 값은 IP 식별용으로 자동 생성되며 다시 실행해도 유지됩니다.

```sql
SELECT (SELECT COUNT(*) FROM game_settings) AS settings,
       (SELECT COUNT(*) FROM ip_activity) AS networks,
       (SELECT COUNT(*) FROM game_visits) AS tickets,
       (SELECT COUNT(*) FROM admin_owner) AS owners,
       (SELECT COUNT(*) FROM admin_sessions) AS sessions,
       (SELECT COUNT(*) FROM admin_attempts) AS attempts;
```

[Cloudflare D1 시작 안내](https://developers.cloudflare.com/d1/get-started/)에 나온 바인딩은 저장소의 Wrangler 설정에서 `DB`로 지정했습니다. 이 설정으로 배포할 때 연결됩니다. D1 콘솔에서 테이블을 만드는 작업은 별도로 필요합니다.

## 2. 최초 비밀번호 설정

1. [D1 콘솔](https://dash.cloudflare.com/?to=/:account/workers/d1)에서 본인만 볼 수 있는 상태로 아래 쿼리를 실행하고 `setup_key`를 복사하세요. 이 키를 가진 사람이 최초 관리자 비밀번호를 정할 수 있습니다. 키와 비밀번호를 채팅·스크린샷·Git에 남기지 마세요.

```sql
SELECT setup_key FROM admin_owner WHERE id = 1;
```

2. [코드 배포](../../README.md#현재-배포-방식) 후 `https://game.topokids.workers.dev/admin`을 여세요. [최초 설정 화면](../readme/setup.png)에서 키와 **정확히 5자**인 새 비밀번호를 입력하고 비밀번호를 한 번 더 입력하세요. **설정하고 로그인**을 누르면 키가 폐기되고 이후에는 [비밀번호만 입력](../readme/login.png)합니다. 키가 NULL이면 이미 설정된 상태입니다.
3. 별도 Worker Secret, 이메일 인증, Cloudflare Access 가입은 필요하지 않습니다. 이미 Access에서 해당 경로에 정책을 적용했다면 그 인증이 먼저 나타날 수 있습니다. 설정 화면이 예상과 다르면 배포 버전·D1 바인딩·이전 정책부터 확인하세요.

최초 설정과 재설정에만 5자 제한이 적용됩니다. 기존 비밀번호는 그대로 사용할 수 있습니다. 5자는 [NIST의 단일 요소 인증 기준](https://pages.nist.gov/800-63-4/sp800-63b.html)인 최소 15자보다 짧아 추측에 취약합니다. 다른 서비스와 겹치지 않는 무작위 조합을 쓰세요.

## 3. 차단 해제와 비밀번호 복구

- 같은 IP에서 최초 키 또는 비밀번호 인증에 **연속 5회 실패**하면 그 IP에서는 관리자 기능을 사용할 수 없습니다. 새로고침이나 시간이 지나도 풀리지 않습니다. 정상 로그인하면 그 IP의 이전 실패 횟수가 초기화됩니다. 참가자 게임용 IP 차단과 별개입니다. IP는 바뀔 수 있고 같은 와이파이의 다른 기기도 함께 제한될 수 있습니다.
- 차단 화면이 표시되면 D1 콘솔에서 아래 첫 쿼리로 차단 시각을 확인하세요. 본인 기록을 확인한 경우에만 두 번째 쿼리의 자리표시자를 해당 행의 `network` 전체로 바꿔 실행하세요. 관리자 페이지를 새로고침하면 다시 로그인할 수 있습니다. 이 작업은 참가 기록을 바꾸지 않습니다.

```sql
SELECT network, datetime(last_try, 'unixepoch', '+9 hours') AS blocked_kst
FROM admin_attempts WHERE attempts >= 5 ORDER BY last_try DESC;

DELETE FROM admin_attempts WHERE network = '확인한_식별값' AND attempts >= 5;
```

- 비밀번호를 잊거나 최초 키가 노출되면 아래 복구 쿼리를 D1 콘솔에서 본인이 직접 실행하세요. 기존 비밀번호와 모든 관리자 세션이 무효화됩니다. 차단된 IP는 필요한 경우 위 순서로 별도 해제하세요. 그런 다음 2단계에서 새 키를 확인하고 다시 설정하세요.

```sql
UPDATE admin_owner
SET password_hash = NULL, setup_key = lower(hex(randomblob(24))), salt = lower(hex(randomblob(16)))
WHERE id = 1;
```

- HTTPS에서 브라우저는 임의의 솔트와 PBKDF2-HMAC-SHA256 60만 회로 인증값을 만듭니다. Worker가 인증값을 다시 해시해 D1에 저장하고 비교합니다. 인증값도 비밀번호처럼 다루세요. 로그인 요청 본문을 로그에 남기지 마세요. [OWASP 비밀번호 저장 안내](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- 로그인은 최대 8시간 유지됩니다. Worker가 요청마다 세션과 IP 차단 상태를 확인합니다. 로그아웃하면 해당 세션을 폐기합니다. 공용 기기에서는 비밀번호를 저장하지 말고 다른 관리자 탭도 닫으세요. [세션 쿠키 보호](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

## 4. 배포 후 확인과 현장 사용

- 시크릿 창에서 게임 첫 화면은 로그인 없이 열리고 `/admin`에서는 인증을 요구하는지 확인하세요. 비밀번호로 로그인한 뒤 다른 사람에게 화면과 미사용 코드가 보이지 않게 하세요. 운영 DB에서 시험한 기록도 통계에 남습니다.
- **＋ 코드 발급**을 한 번 누르면 순번과 6자리 코드가 생깁니다. 앞의 0도 포함해서 전달하세요. 미사용 코드는 자동 만료되지 않으니 현장에서 필요한 만큼만 발급하세요. 응답이 끊겼다면 같은 화면에서 같은 발급 버튼을 다시 누르세요. 페이지를 닫았다면 최근 내역부터 확인하세요.
- **게임 시작하기**에서 코드를 확인하면 바로 사용 처리합니다. 다른 브라우저에서 같은 코드를 다시 쓸 수 없습니다. 인증 응답만 유실됐다면 같은 탭에서 같은 코드를 다시 입력하세요. 플레이 중 새로고침하면 게임을 이어갈 수 없습니다.
- **재도전 허용**은 탈락했거나 중단된 건에 새 순번과 코드를 발급합니다. 원래 결과를 보존하고 새 번호와 연결합니다. 진행 중인 건을 재발급하면 원래 판의 결과 접수가 막히니 중단 여부를 먼저 확인하세요. 탈락자는 **재도전 코드**를 누릅니다. 공용 기기에 결과가 남았으면 확인 후 결과 제목을 10초 안에 10번 눌러 기기 기록만 지우세요.
- **상품 지급**은 관리자 화면에서 클리어 번호와 미지급 상태를 대조하고 한 번만 처리하세요. 지급 시각이 기록됩니다. 결과 화면 사진만으로 지급하지 마세요. 서버는 받은 결과의 범위와 중복을 검사하며 플레이 자체의 진위나 한 사람의 신원은 보증하지 않습니다.
- **참여 내역**은 발급 순번 내림차순으로 10건씩 표시합니다. 번호, 코드, 발급 날짜·시간(예시 `12-24 14:30`), IP 식별값으로 검색하고 상태로 좁힐 수 있습니다. 상단 통계는 전체 기준이며 참여 완료는 클리어와 탈락의 합입니다. 발급·시작·종료·지급은 서버 저장 시각을 한국 시각으로 표시합니다. 소요 시간은 선택 시간만 더합니다.
- **반복 접속 및 차단 IP**는 같은 IP의 첫 요청부터 5분 구간에 첫 화면 접속 또는 6자리 코드 제출 중 하나가 3회에 이르면 관리자 화면에 나타납니다. 열려 있는 동안 30초마다 갱신되며 직접 새로고침할 수 있습니다. 같은 구간에 잘못된 코드가 10회면 구간이 끝날 때까지 입력을 제한합니다. **차단**은 해제할 때까지 신규 참여만 막고 진행 중 결과는 받습니다. 같은 와이파이·통신사의 여러 사람이 한 IP를 쓸 수 있고 IP는 바뀔 수 있습니다.
- Worker는 Cloudflare가 전달한 IP를 DB별 키로 HMAC 처리합니다. D1에는 원본 IP 대신 식별값과 활동 집계가 남고, 화면에는 식별값 앞 10자리만 표시됩니다. IP별로 최근 집계 한 건을 유지합니다. 발급 기록과 식별값은 자동 삭제되지 않습니다. 행사 전 보관 기간과 정리 절차를 정하고 [무료 한도와 장애 대응](../../README.md#무료-한도와-장애-대응)을 확인하세요.
