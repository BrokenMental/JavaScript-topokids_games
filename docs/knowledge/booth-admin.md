# 부스 관리자 설정과 운영

게임 주소는 `https://game.topokids.workers.dev/`, 관리자 주소는 같은 호스트의 `/admin`입니다. 설정은 Cloudflare 대시보드에서 합니다. 이 저장소에는 관리자 비밀번호를 적지 않습니다.

## 1. D1 준비

1. 게임과 같은 계정의 [D1 관리 화면](https://dash.cloudflare.com/?to=/:account/workers/d1)에서 이미 만든 **game-db**를 선택하세요. 개요의 Database ID가 [설정](../../wrangler.jsonc)의 `database_id`와 같은지 확인하세요. DB를 더 만들 필요가 없습니다.
2. **Console**에서 `PRAGMA table_info(game_visits);`를 실행하세요. 테이블이 없는 빈 DB와 최신 구조(`code` 행의 `notnull` 값이 0이고 `prize_at` 열이 있음)에서는 [최신 SQL 파일](../../migrations/0001_game_visits.sql) 전체를 붙여 넣고 **Execute**를 누르세요. 여러 문장을 한 번에 받지 않는 화면이면 위에서부터 한 문장씩 실행하세요. 이미 테이블이 있고 구조가 다르면 먼저 [기존 참가 기록 이전](#기존-참가-기록-이전)을 확인하세요.
3. 아래 쿼리를 실행하세요. 새 DB의 결과는 순서대로 **1, 0, 0, 1, 0, 0, 1**입니다. 같은 파일을 다시 실행해도 기존 설정과 키는 유지됩니다.

```sql
SELECT (SELECT COUNT(*) FROM game_settings) AS settings,
       (SELECT COUNT(*) FROM ip_activity) AS networks,
       (SELECT COUNT(*) FROM game_visits) AS tickets,
       (SELECT COUNT(*) FROM admin_owner) AS owners,
       (SELECT COUNT(*) FROM admin_sessions) AS sessions,
       (SELECT COUNT(*) FROM admin_attempts) AS attempts,
       (SELECT COUNT(*) FROM admission_settings) AS admission;
```

[Cloudflare D1 시작 안내](https://developers.cloudflare.com/d1/get-started/)에 나온 바인딩은 저장소의 Wrangler 설정에서 `DB`로 지정했습니다. 이 설정으로 배포할 때 연결됩니다. D1 콘솔에서 테이블을 만드는 작업은 별도로 필요합니다.

### 기존 참가 기록 이전

빈 DB에서는 이 절차를 건너뛰세요. 이전 버전의 `game_visits`에서 `code` 행의 `notnull` 값이 1이면 코드 없이 시작하는 행을 저장할 수 없습니다. 파일을 다시 실행해도 기존 열의 제약은 바뀌지 않습니다. [D1의 테이블 정보 조회](https://developers.cloudflare.com/d1/sql-api/sql-statements/)로 아래 복사문에 나온 13개 열이 모두 있는지 확인하세요. 열 구성이 다르거나 이미 `game_visits_before_direct`가 있으면 이 절차를 중단하고 기존 자료를 보존하세요.

1. 발급·입장·결과 등 모든 쓰기를 멈추고 DB를 백업하세요. 아래 한 문장으로 이전 테이블을 보관하세요.

```sql
ALTER TABLE game_visits RENAME TO game_visits_before_direct;
```

2. [최신 SQL 파일](../../migrations/0001_game_visits.sql) 전체를 실행해 새 테이블을 만든 뒤 아래 복사문을 한 번 실행하세요.

```sql
INSERT INTO game_visits (visit_no, code, issue_key, issued_at, retry_of, visit_key, network,
                         visited_at, result, round_no, elapsed_ms, finished_at, prize_at)
SELECT visit_no, code, issue_key, issued_at, retry_of, visit_key, network,
       visited_at, result, round_no, elapsed_ms, finished_at, prize_at
FROM game_visits_before_direct ORDER BY visit_no;
```

3. 아래 두 쿼리를 각각 실행하세요. 건수가 같고 외래 키 오류가 0건일 때만 운영을 재개하세요. 이전 테이블에도 IP 식별값 등 기록이 남으므로 보관 기간과 저장 공간을 함께 관리하세요.

```sql
SELECT (SELECT COUNT(*) FROM game_visits_before_direct) AS old_count,
       (SELECT COUNT(*) FROM game_visits) AS new_count;
PRAGMA foreign_key_check;
```

## 2. 최초 비밀번호 설정

1. [D1 콘솔](https://dash.cloudflare.com/?to=/:account/workers/d1)에서 본인만 볼 수 있는 상태로 아래 쿼리를 실행하고 `setup_key`를 복사하세요. 이 키를 가진 사람이 최초 관리자 비밀번호를 정할 수 있습니다. 키와 비밀번호를 채팅·스크린샷·Git에 남기지 마세요.

```sql
SELECT setup_key FROM admin_owner WHERE id = 1;
```

2. [코드 배포](../../README.md#현재-배포-방식) 후 `https://game.topokids.workers.dev/admin`을 여세요. [최초 설정 화면](../readme/setup.png)에서 키와 **정확히 5자**인 새 비밀번호를 입력하고 비밀번호를 한 번 더 입력하세요. **설정하고 로그인**을 누르면 키가 폐기되고 이후에는 [비밀번호만 입력](../readme/login.png)합니다. 키가 NULL이면 이미 설정된 상태입니다.
3. 별도 Worker Secret, 이메일 인증, Cloudflare Access 가입은 필요하지 않습니다. 이미 Access에서 해당 경로에 정책을 적용했다면 그 인증이 먼저 나타날 수 있습니다. 설정 화면이 예상과 다르면 배포 버전·D1 바인딩·이전 정책부터 확인하세요.

최초 설정과 재설정에만 5자 제한이 적용됩니다. 기존 비밀번호는 그대로 사용할 수 있습니다. 5자는 [NIST의 단일 요소 인증 기준](https://pages.nist.gov/800-63-4/sp800-63b.html)인 최소 15자보다 짧아 추측에 취약합니다. 다른 서비스와 겹치지 않는 무작위 조합을 쓰세요.

## 3. 차단 해제와 비밀번호 복구

- 최초 등록 후 비밀번호를 잊었다면 **`/admin`의 토포키즈 로고를 10초 안에 20번** 누르세요. 로그인·접근 차단 화면과 로그인 후 부스 관리 화면에서 [초기화 창](../readme/recovery.png)이 열립니다. 게임 화면 로고에는 이 기능이 없습니다.
- D1 콘솔에서 아래 쿼리로 현재 **복구 키**를 확인하세요. 최초 설정 키와 별개입니다. 키를 다른 사람에게 공유하지 마세요. 로컬 시험 서버에서는 서버를 실행한 터미널에 `recovery`를 입력하고 Enter를 누르세요.

```sql
SELECT recovery_key FROM admission_settings WHERE id = 1;
```

- 복구 키와 새 비밀번호 5자를 입력하고 비밀번호를 한 번 더 입력한 뒤 **변경하기**를 누르세요. 성공하면 모든 관리자 세션을 종료하고 복구를 요청한 IP의 관리자 차단을 해제합니다. 복구 키는 자동 교체됩니다. 새 비밀번호로 다시 로그인하세요. 참가 내역, 참가자 IP 차단과 입장 설정은 유지됩니다.
- 같은 IP에서 최초 키 또는 비밀번호 인증에 **연속 5회 실패**하면 그 IP에서는 관리자 기능을 사용할 수 없습니다. 새로고침이나 시간이 지나도 풀리지 않습니다. 정상 로그인하면 그 IP의 이전 실패 횟수가 초기화됩니다. 참가자 게임용 IP 차단과 별개입니다. IP는 바뀔 수 있고 같은 와이파이의 다른 기기도 함께 제한될 수 있습니다.
- 차단 화면이 표시되면 D1 콘솔에서 아래 첫 쿼리로 차단 시각을 확인하세요. 본인 기록을 확인한 경우에만 두 번째 쿼리의 자리표시자를 해당 행의 `network` 전체로 바꿔 실행하세요. 관리자 페이지를 새로고침하면 다시 로그인할 수 있습니다. 이 작업은 참가 기록을 바꾸지 않습니다.

```sql
SELECT network, datetime(last_try, 'unixepoch', '+9 hours') AS blocked_kst
FROM admin_attempts WHERE attempts >= 5 ORDER BY last_try DESC;

DELETE FROM admin_attempts WHERE network = '확인한_식별값' AND attempts >= 5;
```

- `/admin` 자체가 열리지 않으면 Worker와 D1 연결을 먼저 복구해야 합니다. 최초 키가 노출됐거나 수동으로 최초 설정 상태로 되돌릴 때만 아래 쿼리를 D1 콘솔에서 직접 실행하세요. 기존 비밀번호와 모든 관리자 세션이 무효화되고 복구 키도 교체됩니다. 차단된 IP는 필요한 경우 위 순서로 별도 해제하세요. 그런 다음 2단계에서 새 최초 설정 키를 확인하고 다시 설정하세요.

```sql
UPDATE admission_settings SET recovery_key = lower(hex(randomblob(24))) WHERE id = 1;
UPDATE admin_owner
SET password_hash = NULL, setup_key = lower(hex(randomblob(24))), salt = lower(hex(randomblob(16)))
WHERE id = 1;
```

- HTTPS에서 브라우저는 임의의 솔트와 PBKDF2-HMAC-SHA256 60만 회로 인증값을 만듭니다. Worker가 인증값을 다시 해시해 D1에 저장하고 비교합니다. 인증값도 비밀번호처럼 다루세요. 로그인 요청 본문을 로그에 남기지 마세요. [OWASP 비밀번호 저장 안내](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- 로그인은 최대 8시간 유지됩니다. Worker가 요청마다 세션과 IP 차단 상태를 확인합니다. 로그아웃하면 해당 세션을 폐기합니다. 공용 기기에서는 비밀번호를 저장하지 말고 다른 관리자 탭도 닫으세요. [세션 쿠키 보호](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

## 4. 배포 후 확인과 현장 사용

- 시크릿 창에서 게임 첫 화면은 로그인 없이 열리고 `/admin`에서는 인증을 요구하는지 확인하세요. 비밀번호로 로그인한 뒤 다른 사람에게 화면과 미사용 코드가 보이지 않게 하세요. 운영 DB에서 시험한 기록도 통계에 남습니다.
- **발급 수량**에 1~100개를 입력하고 **＋ 코드 발급**을 누르세요. 여러 개는 한 번 더 확인한 뒤 [미사용 목록](../readme/unused.png)이 자동으로 열립니다. 다음 수량은 1개로 돌아갑니다. 응답이 끊기면 같은 화면에서 수량을 바꾸지 않고 같은 버튼을 다시 누르세요. 페이지를 닫았다면 최근 내역부터 확인하세요.
- **코드 없이 입장**은 기본 OFF입니다. 발급을 생략하려면 스위치를 누르고 확인창에서 승인하세요. ON이면 게임 주소를 연 참가자는 로그인이나 코드 입력 없이 **게임 시작하기**를 누르면 됩니다. 이미 코드 창이 열렸다면 닫고 시작 버튼을 다시 누르세요. 관리자 로그아웃 후에도 ON이 유지되므로 끝나면 직접 끄세요. OFF로 바꿔도 진행 중인 게임은 정상 종료할 수 있습니다.
- ON에서도 기존 브라우저의 결과 복원과 IP 차단은 유지됩니다. 다른 브라우저나 기록을 지운 기기에서 반복 참여할 수 있습니다. Worker와 D1 연결은 계속 필요합니다. 기존 미사용 코드의 5분 기한은 계속 흐릅니다.
- **번호**는 코드 발급과 코드 없는 입장을 합친 순번입니다. **전체 발급**은 실제 코드 수입니다. 코드 없이 시작한 건수는 스위치 옆에 따로 표시하며 상태에서 **코드 없이 입장**으로 조회합니다. 일반 입장에서는 **참가 코드** 열의 숫자 6자리를 앞의 0까지 전달하세요. 같은 DB에 남아 있는 코드는 사용·만료 여부와 관계없이 다시 발급되지 않습니다. 조합은 100만 가지입니다.
- 코드는 **발급 시각부터 5분간** 유효합니다. 오후 2시에 발급했다면 오후 2시 5분이 되기 전에 서버에서 게임 시작을 승인받아야 합니다. 일괄 발급한 코드는 모두 함께 만료되므로 바로 참여할 인원만큼 준비하세요. 재도전 코드도 발급 후 5분간 유효합니다. 이미 시작한 게임은 입장 기한이 지나도 결과를 제출할 수 있습니다.
- 참여 내역의 상태 드롭다운에서 **미사용**을 선택하면 현재 입장 가능한 코드와 발급·만료 시각이 10건씩 표시됩니다. 전달만 한 코드는 시작하거나 만료될 때까지 남습니다. 즉시 확인하려면 **새로고침**을 누르세요. **만료**에는 기한 내 사용하지 않은 코드만 나옵니다. 필요한 경우 새 코드를 발급하세요. **전체 상태**를 선택하면 검색어를 유지한 채 모든 상태를 조회합니다. 검색어도 지우려면 **초기화**를 누르세요.
- **게임 시작하기**에서 코드를 확인하면 바로 사용 처리합니다. 다른 브라우저에서 같은 코드를 다시 쓸 수 없습니다. 인증 응답만 유실됐다면 같은 탭에서 같은 코드를 다시 입력하세요. 플레이 중 새로고침하면 게임을 이어갈 수 없습니다.
- **재도전 허용**은 탈락했거나 중단된 건에 새 순번과 코드를 발급합니다. 원래 결과를 보존하고 새 번호와 연결합니다. 진행 중인 건을 재발급하면 원래 판의 결과 접수가 막히니 중단 여부를 먼저 확인하세요. 탈락자는 **재도전 코드**를 누릅니다. 공용 기기에 결과가 남았으면 확인 후 결과 제목을 10초 안에 10번 눌러 기기 기록만 지우세요.
- **상품 지급**은 관리자 화면에서 클리어 번호와 미지급 상태를 대조하고 한 번만 처리하세요. 지급 시각이 기록됩니다. 결과 화면 사진만으로 지급하지 마세요. 서버는 받은 결과의 범위와 중복을 검사하며 플레이 자체의 진위나 한 사람의 신원은 보증하지 않습니다.
- **참여 내역**은 접속 번호 내림차순으로 10건씩 표시합니다. 번호, 코드, 발급 날짜·시간 또는 코드 없이 입장한 날짜·시간(예시 `12-24 14:30`), IP 식별값으로 검색하고 상태로 좁힐 수 있습니다. 상단 통계는 전체 기준이며 참여 완료는 클리어와 탈락의 합입니다. 발급·시작·종료·지급은 서버 저장 시각을 한국 시각으로 표시합니다. 소요 시간은 선택 시간만 더합니다.
- **반복 접속 및 차단 IP**는 같은 IP의 첫 요청부터 5분 구간에 첫 화면 접속 또는 입장 시도(코드 제출과 코드 없는 입장 포함) 중 하나가 3회에 이르면 관리자 화면에 나타납니다. 열려 있는 동안 30초마다 갱신되며 직접 새로고침할 수 있습니다. 같은 구간에 잘못된 코드가 10회면 구간이 끝날 때까지 입력을 제한합니다. **차단**은 해제할 때까지 신규 참여만 막고 진행 중 결과는 받습니다. 같은 와이파이·통신사의 여러 사람이 한 IP를 쓸 수 있고 IP는 바뀔 수 있습니다.
- Worker는 Cloudflare가 전달한 IP를 DB별 키로 HMAC 처리합니다. D1에는 원본 IP 대신 식별값과 활동 집계가 남고, 화면에는 식별값 앞 10자리만 표시됩니다. IP별로 최근 집계 한 건을 유지합니다. 발급 기록과 식별값은 자동 삭제되지 않습니다. 행사 전 보관 기간과 정리 절차를 정하고 [무료 한도와 장애 대응](../../README.md#무료-한도와-장애-대응)을 확인하세요.
