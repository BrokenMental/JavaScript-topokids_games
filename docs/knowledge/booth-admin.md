# 부스 관리자 설정과 운영

게임 주소는 `https://game.topokids.workers.dev/`, 관리자 주소는 같은 호스트의 `/admin`입니다. 설정은 Cloudflare 대시보드에서 합니다. 이 저장소에는 로그인 이메일이나 비밀값을 적지 않습니다.

## 1. 빈 D1 준비

1. 게임과 같은 계정의 [D1 관리 화면](https://dash.cloudflare.com/?to=/:account/workers/d1)에서 이미 만든 **game-db**를 선택하세요. 개요의 Database ID가 [설정](../../wrangler.jsonc)의 `database_id`와 같은지 확인하세요. DB를 더 만들 필요가 없습니다.
2. **Console**에서 [최신 SQL 파일](../../migrations/0001_game_visits.sql)의 전체 내용을 붙여 넣고 **Execute**를 누르세요. 여러 문장을 한 번에 받지 않는 화면이면 세미콜론 단위로 위에서부터 실행하세요. 이 파일은 빈 DB용입니다. 예전 `game_visits`가 있으면 먼저 `PRAGMA table_info(game_visits);`로 확인하세요. `code`나 `prize_at`이 없는 구형 테이블은 이 파일로 변환되지 않습니다. 삭제하지 말고 별도 이전을 준비하세요.
3. 아래 쿼리를 실행하세요. 새 DB의 결과는 순서대로 **1, 0, 0**입니다. 설정 행의 임의 값은 IP 식별용으로 자동 생성되며 다시 실행해도 유지됩니다.

```sql
SELECT (SELECT COUNT(*) FROM game_settings) AS settings,
       (SELECT COUNT(*) FROM ip_activity) AS networks,
       (SELECT COUNT(*) FROM game_visits) AS tickets;
```

[Cloudflare D1 시작 안내](https://developers.cloudflare.com/d1/get-started/)에 나온 바인딩은 저장소의 Wrangler 설정에서 `DB`로 지정했습니다. 이 설정으로 배포할 때 연결됩니다. D1 콘솔에서 테이블을 만드는 작업은 별도로 필요합니다.

## 2. 나만 로그인하도록 설정

Cloudflare Access는 지정한 주소를 열기 전에 로그인과 허용 정책을 확인합니다. 이 구성에서는 운영자 한 명만 로그인합니다. 참가자는 QR로 공개 게임을 열고 관리자가 준 참가 코드를 사용합니다.

1. [Cloudflare](https://dash.cloudflare.com/) 계정에서 **Zero Trust**로 들어가세요. 처음이면 팀 이름을 정하고 **Free**를 선택하세요. [무료 플랜](https://www.cloudflare.com/plans/zero-trust-services/)은 50명 한도입니다. [가입 안내](https://developers.cloudflare.com/learning-paths/secure-internet-traffic/initial-setup/create-zero-trust-org/)에 따르면 무료 플랜도 결제 정보 입력 단계가 있지만 무료 선택 시 청구되지 않습니다.
2. 이메일 인증을 쓰려면 **Zero Trust → Integrations → Identity providers**에서 **One-time PIN**이 있는지 확인하고 없으면 추가하세요. [이메일 PIN 설정 안내](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)를 참고하세요. 이 PIN은 본인 메일로 받는 관리자 로그인용입니다.
3. **Zero Trust → Access controls → Applications → Add an application → Self-hosted and private**에서 이름을 정하고 **Add public hostname**을 누르세요. 호스트는 `game.topokids.workers.dev`, Path는 `admin`입니다. 목록에 호스트가 안 보이면 **Switch to custom input**을 확인하세요. 최종 경로가 정확히 `game.topokids.workers.dev/admin`이어야 합니다. `/admin/*`만 입력하면 기본 경로를 놓칠 수 있습니다. Worker 전체를 보호하면 참가자도 로그인해야 합니다. [경로 보호](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)와 [앱 등록 안내](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)를 참고하세요.
4. 이 앱에 **Allow** 정책 하나를 추가하고 **Include → Emails**에 본인 이메일 주소 하나만 넣으세요. Everyone, 이메일 도메인 전체, Bypass는 사용하지 않습니다. 로그인 방법에 One-time PIN을 선택하고 앱을 저장하세요. [Access 정책](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)
5. **Applications**에서 방금 만든 앱을 선택하고 **Additional settings → Application Audience (AUD) Tag**를 복사하세요. 팀 이름은 **Zero Trust → Settings**에서 확인할 수 있습니다. [AUD 확인 방법](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

## 3. Worker에 설정 연결

[Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) → **game → Settings → Variables and Secrets → Add**에서 유형을 **Secret**으로 정하고 아래 세 개를 각각 입력하세요. 빌드 환경변수와 구분하세요.

| 이름 | 값 |
| --- | --- |
| `ACCESS_TEAM` | 팀 도메인이 `sample.cloudflareaccess.com`이면 `sample`만 입력. Worker의 하위 도메인과 다를 수 있음 |
| `ACCESS_AUD` | 방금 만든 관리자용 앱의 AUD 태그 전체 |
| `ADMIN_EMAIL` | Allow에 등록한 본인의 이메일 주소 한 개 |

[Worker 설정 적용](https://developers.cloudflare.com/workers/configuration/secrets/)은 **Deploy**로 현재 Worker에 반영합니다. 버전 저장만 하면 활성 버전에 반영되지 않습니다. 이 작업으로 PC의 코드가 업로드되지는 않습니다. 저장소의 새 코드 배포는 [배포 절차](../../README.md#현재-배포-방식)에 따릅니다.

Worker는 관리자 화면과 모든 관리 명령을 동일한 `/admin`에서 처리합니다. 정적 자산을 함께 제공하는 Worker에는 [ctx.access 전달 제한](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)이 있어, 팀의 공개 키로 [Access 앱 토큰](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)의 서명, 발급자, 앱, 유효 시간, 이메일을 확인합니다. 로그인 후 403이 나오면 앱 경로와 위 세 값부터 확인하세요. 로그인 세션이 만료되면 관리자 페이지를 다시 여세요.

## 4. 배포 후 확인과 현장 사용

- 시크릿 창에서 게임 첫 화면은 로그인 없이 열리고 `/admin`에서는 인증을 요구하는지 확인하세요. 본인 이메일로 로그인한 뒤 다른 사람에게 화면과 미사용 코드가 보이지 않게 하세요. 운영 DB에서 시험한 기록도 통계에 남습니다.
- **＋ 코드 발급**을 한 번 누르면 순번과 6자리 코드가 생깁니다. 앞의 0도 포함해서 전달하세요. 미사용 코드는 자동 만료되지 않으니 현장에서 필요한 만큼만 발급하세요. 응답이 끊겼다면 같은 화면에서 같은 발급 버튼을 다시 누르세요. 페이지를 닫았다면 최근 내역부터 확인하세요.
- **게임 시작하기**에서 코드를 확인하면 바로 사용 처리합니다. 다른 브라우저에서 같은 코드를 다시 쓸 수 없습니다. 인증 응답만 유실됐다면 같은 탭에서 같은 코드를 다시 입력하세요. 플레이 중 새로고침하면 게임을 이어갈 수 없습니다.
- **재도전 허용**은 탈락했거나 중단된 건에 새 순번과 코드를 발급합니다. 원래 결과를 보존하고 새 번호와 연결합니다. 진행 중인 건을 재발급하면 원래 판의 결과 접수가 막히니 중단 여부를 먼저 확인하세요. 탈락자는 **재도전 코드**를 누릅니다. 공용 기기에 결과가 남았으면 확인 후 결과 제목을 10초 안에 10번 눌러 기기 기록만 지우세요.
- **상품 지급**은 관리자 화면에서 클리어 번호와 미지급 상태를 대조하고 한 번만 처리하세요. 지급 시각이 기록됩니다. 결과 화면 사진만으로 지급하지 마세요. 서버는 받은 결과의 범위와 중복을 검사하며 플레이 자체의 진위나 한 사람의 신원은 보증하지 않습니다.
- **참여 내역**은 발급 순번 내림차순으로 10건씩 표시합니다. 번호, 코드, 발급 날짜·시간(예시 `12-24 14:30`), IP 식별값으로 검색하고 상태로 좁힐 수 있습니다. 상단 통계는 전체 기준이며 참여 완료는 클리어와 탈락의 합입니다. 발급·시작·종료·지급은 서버 저장 시각을 한국 시각으로 표시합니다. 소요 시간은 선택 시간만 더합니다.
- **반복 접속 및 차단 IP**는 같은 IP의 첫 요청부터 5분 구간에 첫 화면 접속 또는 6자리 코드 제출 중 하나가 3회에 이르면 관리자 화면에 나타납니다. 열려 있는 동안 30초마다 갱신되며 직접 새로고침할 수 있습니다. 같은 구간에 잘못된 코드가 10회면 구간이 끝날 때까지 입력을 제한합니다. **차단**은 해제할 때까지 신규 참여만 막고 진행 중 결과는 받습니다. 같은 와이파이·통신사의 여러 사람이 한 IP를 쓸 수 있고 IP는 바뀔 수 있습니다.
- Worker는 Cloudflare가 전달한 IP를 DB별 키로 HMAC 처리합니다. D1에는 원본 IP 대신 식별값과 활동 집계가 남고, 화면에는 식별값 앞 10자리만 표시됩니다. IP별로 최근 집계 한 건을 유지합니다. 발급 기록과 식별값은 자동 삭제되지 않습니다. 행사 전 보관 기간과 정리 절차를 정하고 [무료 한도와 장애 대응](../../README.md#무료-한도와-장애-대응)을 확인하세요.
