# 캐릭터 찾기!

시작 화면에서 다섯 캐릭터의 얼굴과 이름을 익히고, 매 라운드 힌트를 본 뒤 5초 안에 정답을 고르는 모바일 게임입니다. 문제 유형은 순서대로 진행하고 정답 캐릭터는 한 판에 한 번씩 무작위로 출제합니다. 기록에는 보기를 고르는 시간만 합산합니다.

모든 라운드에서 설명을 읽고 **문제 시작**을 누르면 힌트가 3초 동안 나옵니다. 힌트가 사라지면 5초 안에 정답 하나를 누르세요.

그림·이름·조각 보기는 모두 흰색 카드입니다. ‘게임 시작하기’와 ‘문제 시작’ 버튼만 키보드 키 모양입니다. 정답을 누르면 선택한 카드에 초록색 테두리와 체크 표시가 0.45초간 나타납니다. 이때는 추가 입력을 받지 않고 선택 시간도 멈춥니다.

화면과 게임 로직은 `index.html` 하나에 담겨 있으며 시스템 폰트를 사용합니다. [Worker](worker.mjs)는 D1에 접속 번호와 결과를 기록합니다.

<p align="center">
  <a href="docs/readme/start.png"><img src="docs/readme/start.png" width="175" alt="시작 화면"></a>
  <a href="docs/readme/guide.png"><img src="docs/readme/guide.png" width="175" alt="문제 설명과 문제 시작 버튼"></a>
  <a href="docs/readme/target.png"><img src="docs/readme/target.png" width="175" alt="캐릭터 일부 힌트"></a>
  <a href="docs/readme/preview.png"><img src="docs/readme/preview.png" width="175" alt="첫 라운드 카드"></a>
</p>

| 라운드 | 문제 | 보기 | 조각 크기 | 미리보기 |
| --- | --- | --- | --- | --- |
| 1 | 조각을 보고 전체 그림 찾기 | 그림 9장 (3종 × 3장) | 50% | 3초 |
| 2 | 이름을 보고 캐릭터 찾기 | 그림 12장 (4종 × 3장) | — | 3초 |
| 3 | 캐릭터를 보고 이름 고르기 | 이름 15개 (5종 × 3개) | — | 3초 |
| 4 | 같은 캐릭터의 다른 조각 찾기 | 조각 20장 (5종 × 4장) | 35% | 3초 |
| 5 | 같은 캐릭터의 다른 조각 찾기 | 조각 25장 (5종 × 5장) | 30% | 3초 |

힌트 시간은 3 → 2 → 1로 표시합니다. 캐릭터 그림은 게임 시작 전에 읽고, 설명 화면에서 보기를 미리 그려 힌트가 끝나면 한꺼번에 공개합니다. 1·4·5라운드의 부분 힌트는 크기가 작아져도 캐릭터의 외곽선이 보이는 곳에서 고릅니다. 조각 문제는 각 캐릭터의 두 부위를 섞어 보여 줍니다. 정답 조각은 힌트와 원본 그림의 영역이 전혀 겹치지 않습니다.

<p align="center">
  <a href="docs/readme/name.png"><img src="docs/readme/name.png" width="175" alt="이름 고르기"></a>
  <a href="docs/readme/pieces.png"><img src="docs/readme/pieces.png" width="175" alt="조각 고르기"></a>
  <a href="docs/readme/clear.png"><img src="docs/readme/clear.png" width="175" alt="게임 클리어"></a>
  <a href="docs/readme/miss.png"><img src="docs/readme/miss.png" width="175" alt="탈락"></a>
</p>

## 로컬 테스트

프로젝트 폴더에서 아래 명령을 실행하고 브라우저에서 `http://localhost:8000`을 엽니다. Python 정적 서버는 로컬 미리보기용입니다.

```powershell
python -m http.server 8000
```

브라우저 개발자 도구에서 가로·세로 화면을 확인합니다. 게임은 화면 높이에 맞춰 배치되며 페이지 스크롤 없이 진행합니다. 짧은 가로 화면에서는 결과를 두 열로 나눕니다. 3라운드 이름 카드 15개와 5라운드 조각 25개, 탈락한 문제의 힌트와 선택이 잘리지 않는지 확인합니다.

설명에서 기다려도 카운트다운이 시작되지 않는지, 문제 시작을 누르면 표에 적힌 시간 동안 힌트가 보이는지 확인합니다. 3라운드는 이름 보기가 나오면 캐릭터가 사라져야 합니다. 보기 공개와 동시에 5초 타이머가 시작되고 설명과 힌트 시간은 기록에서 빠집니다.

탈락 화면에는 마지막 문제의 문장과 함께 **문제 힌트**와 **내 선택**이 나란히 표시됩니다. 그림과 조각은 실제로 보았던 이미지로, 이름은 글자로 표시합니다. 시간 초과 시에는 ‘선택 없음’으로 표시합니다. 새로고침해도 같은 문제와 선택이 유지됩니다. 이전 버전의 결과에는 저장된 정보만 표시됩니다.

클리어 화면에는 **플레이 해주셔서 감사해요! 상품을 받아가세요!** 문구와 총 소요 시간, 기기 기준 통과 시각이 표시됩니다. 문제별 내역은 숨깁니다. 클리어 직후에만 폭죽이 터지며 기기의 동작 줄이기 설정을 따릅니다. 새로고침하면 폭죽 없이 안내와 기록을 복원합니다. 저장된 통과 시각이 없는 이전 기록과 탈락 결과에는 통과 시각을 표시하지 않습니다.

현재 브라우저의 [localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)에 한 건을 보관해 결과와 당시 그림을 복원합니다. [D1 연결](#cloudflare-d1-참여-기록-준비) 후에는 통과·탈락 모두 서버 저장이 확인되면 접속 번호를 표시합니다. 번호가 없는 이전 기록은 새 접속으로 등록하지 않습니다. Python 정적 서버에서는 서버 기록을 전송하지 않으므로 번호가 보이지 않습니다.

**저장 미확인 · 새로고침**이 보이면 통신이나 서버 한도가 복구된 뒤 같은 브라우저에서 새로고침하세요. 기록이 동기화되기 전에 초기화하면 미전송 결과가 사라집니다. 다른 브라우저나 프로필로 다시 참여할 수 있고 직접 보낸 요청도 수치 검사를 통과할 수 있습니다. 이 번호만으로 한 사람당 한 번의 참여나 상품 지급을 보증할 수 없습니다. 현장 번호표를 회수하는 방법도 있습니다.

**다음 참가자 시작**은 결과 화면의 제목(‘게임 클리어!’ 또는 ‘N라운드 탈락’)을 첫 터치부터 10초 안에 10번 터치합니다. 10초가 지나면 다음 터치를 새 1회로 셉니다. 성공하면 이 브라우저의 참여 기록이 지워지고 시작 화면이 열립니다. 공용 기기에서는 결과를 확인한 뒤 이 동작을 사용합니다. 동작을 아는 참가자도 자신의 브라우저에서 초기화할 수 있습니다.

**개발자 도구로 초기화**하려면 해당 주소의 콘솔에서 아래 코드를 실행합니다. 참여 기록은 브라우저 프로필과 사이트 주소(origin)별로 저장됩니다.

```js
localStorage.removeItem('illustration-fair-game-result-v1-visit');
localStorage.removeItem('illustration-fair-game-result-v1');
location.reload();
```

## 게임 설정과 이미지

`index.html`의 `GAME_CONFIG`에서 인스타그램 ID(`instagramId`), 문제 유형(`questionTypes`), 공통 힌트 시간(`previewSeconds`), 라운드 제한 시간(`roundSeconds`), 전체 보기 수(`roundCardCounts`), 보기의 캐릭터 종류 수(`roundVarieties`)를 수정할 수 있습니다. 인스타그램 ID를 비우면 화면에서 숨깁니다.

시작 화면에는 `topokids_v1.png`를 변환한 [토포키즈 로고](images/topokids-v1.webp)를, 클리어·탈락 화면에는 [기존 로고](images/logo.png)를 표시합니다. 설명·힌트·선택 화면에서는 로고를 숨깁니다. 체크무늬 배경은 시작할 때 민트색, 문제를 풀 때 흰색과 연회색, 클리어하면 파란색, 탈락하면 빨간색입니다. 브라우저 탭 아이콘은 [쵸리 그림](images/쵸리/character.webp)을 사용합니다. 쵸리 폴더 이름을 바꾸면 `link rel="icon"` 경로도 수정합니다.

### 캐릭터 추가와 교체

라운드와 관계없이 캐릭터당 폴더 하나를 사용합니다. 게임은 각 폴더의 `character.webp`만 읽습니다. `images/` 아래의 로고 PNG 원본(`topokids_v1.png`)과 아래 표의 JPG 5개는 Git에서 제외하므로 따로 백업하세요. 각 폴더의 이전 `character.png`는 구버전입니다.

| 캐릭터 | 폴더 | 원본 | 조각 후보 |
| --- | --- | --- | --- |
| 쵸리 | [images/쵸리](images/쵸리/) | `chori_v2.jpg` | 눈과 머리, 발과 배, 팔 |
| 방울이 | [images/방울이](images/방울이/) | `banguri_v2.jpg` | 목줄과 방울, 귀, 수염 |
| 꾸리 | [images/꾸리](images/꾸리/) | `gguri_v2.jpg` | 머리와 눈, 볼, 팔 |
| 그리미 | [images/그리미](images/그리미/) | `grimi_v2.jpg` | 눈과 볼, 귀, 팔 |
| 두루뭉 | [images/두루뭉](images/두루뭉/) | `durumung_v2.jpg` | 머리, 얼굴 옆선과 눈, 발 |

1. 새 캐릭터는 `images/캐릭터이름/character.webp`로 저장합니다. 이미 배포한 그림을 교체하면 캐시 갱신을 위해 `index.html`의 `loadCharacter`와 탭 아이콘의 버전 값(`?v=2`)을 함께 올립니다.
2. `GAME_CONFIG.characters`에 폴더명과 같은 키를 추가합니다. 예를 들어 `'새친구': [[0.32, 0.25], [0.55, 0.66]]`처럼 적습니다. 브라우저는 설정의 키를 화면 이름과 이미지 경로에 함께 사용합니다. 이름을 바꿀 때는 폴더명과 키를 같이 바꿉니다.
3. 좌표는 왼쪽 위 기준 가로·세로 위치를 0~1로 표시합니다. `hintSizes`는 원본의 짧은 변에 대한 정사각형 조각 한 변의 비율입니다. 캐릭터 외곽을 따라 4라운드 크기에서 서로 겹치지 않는 세 곳을 지정합니다. 5라운드의 작은 조각에도 배경과 윤곽선이 함께 들어오는지 확인합니다. 이미지 가장자리까지 보정한 결과 겹치지 않는 두 곳을 찾을 수 없으면 해당 문제는 전체 그림 찾기로 진행합니다.

게임을 시작하면 캐릭터 목록을 섞어 각 라운드에 서로 다른 정답을 배정합니다. 다섯 종류를 넘으면 그중 다섯 종류를 뽑습니다. 보기에는 정답과 무작위 오답을 같은 횟수로 넣고 섞습니다. 보기 수가 종류 수로 나누어떨어지지 않으면 나머지 자리를 무작위로 한 장씩 배분합니다. 조각 문제에서 정답의 힌트 부위를 제외한 뒤 후보가 한 곳뿐인 캐릭터가 있으면 모두 한 부위씩 사용합니다.

`useImages: 'auto'`에서는 읽지 못한 이미지와 흰 배경 128×128 픽셀이 완전히 같은 중복 그림을 제외합니다. 같은 캐릭터의 다른 포즈는 자동 구분이 어려우므로 한 캐릭터에 한 폴더만 사용하세요. 정답 후보가 부족하면 남는 라운드를 '정답'과 '오답' 텍스트로 채웁니다. 후보가 두 종류 미만이거나 `useImages: false`이면 전부 텍스트로 진행합니다.

`index.html`과 시작·결과 로고, QR, 캐릭터 WebP 전체 합계를 **1,000,000바이트 미만**으로 유지합니다. 이미지 연결 후 개발자 도구의 Network 탭에서 캐시를 끄고 로드 용량을 확인합니다.

유지보수 시 외부 웹폰트와 JS/CSS 라이브러리를 추가하지 않습니다. 480px 이하 세로 화면의 터치 간격과 여백을 유지하고, 참여 결과와 저장된 통과 시각의 복원 동작을 보존합니다. 다시 도전하기와 공유하기 버튼은 두지 않습니다.

## Cloudflare D1 참여 기록 준비

게임 Worker 이름은 `game`, D1 변수명은 `DB`입니다. 이 저장소의 [Wrangler 설정](wrangler.jsonc)과 [테이블](migrations/0001_game_visits.sql)을 함께 사용합니다. HTML만 정적으로 배포하면 API가 동작하지 않습니다.

1. 게임과 같은 계정의 [D1 관리 화면](https://dash.cloudflare.com/?to=/:account/workers/d1)에서 **Create Database**를 누릅니다. 예시 이름은 `game-db`입니다. 한국에서 국내 행사용 DB를 만들 경우 기본 위치 선택을 사용할 수 있습니다. 같은 용도로 이미 만든 DB가 있다면 해당 DB를 엽니다.
2. **Console**에서 [테이블 생성 SQL](migrations/0001_game_visits.sql) 내용을 붙여 넣고 **Execute**를 누릅니다. 기존 행을 삭제하지 않습니다. 같은 이름의 테이블이 이미 있다면 구조가 같은지 `PRAGMA table_info(game_visits);`로 확인하세요. 이 SQL은 기존 구조를 변경하지 않습니다.
3. `SELECT COUNT(*) AS visits FROM game_visits;`를 실행합니다. 새 테이블은 0을 반환합니다. 실제 방문과 섞이지 않도록 운영 DB에 연습 기록을 넣을 필요는 없습니다.
4. D1의 Database ID가 `wrangler.jsonc`의 `database_id`와 일치하는지 확인합니다. 계정 ID나 API 토큰을 넣지 않습니다. 대시보드에서 별도 바인딩을 중복 생성할 필요가 없습니다. [Cloudflare D1 시작 안내](https://developers.cloudflare.com/d1/get-started/)
5. 배포 전 `game`의 Settings → Build에서 저장소와 `main` 브랜치, 배포 명령을 확인합니다. `npx wrangler deploy`가 루트 설정을 사용해야 합니다. 정적 파일만 배포하는 명령은 교체해야 합니다. [.assetsignore](.assetsignore)는 index.html과 게임용 이미지 경로만 정적 배포에 포함합니다. 푸시와 운영 검증은 요청이 있을 때 진행합니다.

첫 화면에서 `POST /api/visit`로 접속 번호를 발급합니다. 게임은 응답을 기다리지 않습니다. 종료 후 `POST /api/result`로 같은 키의 미완료 행만 갱신합니다. 브라우저에서 보내는 데이터는 임의 키와 종료 사유, 라운드, 선택 시간(밀리초)입니다. 힌트·선택 그림과 이름, IP 주소는 이 테이블에 저장하지 않습니다. 결과 초기화는 D1 기록을 지우지 않습니다.

API 호출은 `GAME_CONFIG.recordVisits`에서 게임 주소와 로컬 8787번 서버에만 허용합니다. 주소가 바뀔 때 QR과 함께 갱신하세요. Node.js 24에서 `node --test test/worker.test.mjs`로 SQLite 메모리 DB와 Worker 로직을 검사할 수 있습니다. 이 테스트는 Cloudflare 계정에 연결하지 않습니다.

연동 후 최근 50건은 D1 콘솔에서 다음 쿼리로 조회할 수 있습니다.

```sql
SELECT visit_no, datetime(visited_at, '+9 hours') AS visited_kst,
       result, round_no, round(elapsed_ms / 1000.0, 2) AS seconds,
       datetime(finished_at, '+9 hours') AS finished_kst
FROM game_visits ORDER BY visit_no DESC LIMIT 50;
```

`visit_no`는 서버의 접수 순번입니다. `visit_key`는 같은 접속의 재요청을 구분하는 임의 UUID입니다. 접속 순번에는 빈 번호가 생길 수 있어 전체 건수는 `COUNT(*)`로 셉니다. `pending`은 결과가 도착하지 않은 상태이며 `clear`는 통과, `wrong`은 오답, `timeout`은 시간 초과입니다. DB 시각은 요청이 저장된 시각(UTC)이며 위 조회에서는 한국 시각으로 표시합니다. 재시도 시 기기에 표시된 통과 시각과 다를 수 있습니다. 라운드 수나 제한 시간을 바꾸면 Worker와 DB의 제약 조건도 확인하세요.

### 무료 한도와 장애 대응

Workers Free 기준 계정의 다른 프로젝트와 일일 사용량을 공유합니다. 하루는 한국 시각 오전 9시에 갱신됩니다. 유료 전환은 하지 않습니다.

| 항목 | 무료 한도 | 초과 시 |
| --- | --- | --- |
| [D1 읽기와 쓰기](https://developers.cloudflare.com/d1/platform/pricing/) | 하루 읽기 500만 행, 쓰기 10만 행 | 일일 한도 갱신까지 쿼리 실패 |
| [D1 저장 공간](https://developers.cloudflare.com/d1/platform/limits/) | DB당 500MB, 계정 총 5GB | 공간을 확보할 때까지 추가 저장 제한 |
| [Workers 동적 요청](https://developers.cloudflare.com/workers/platform/limits/) | 하루 10만 회 | 동적 요청에 1027 오류 가능 |

정상 참여 한 건에 보통 두 번 API를 호출합니다. 인덱스 갱신, 재시도, 관리자 조회도 사용량에 포함될 수 있습니다. 게임이 열린 상태에서는 DB 응답이 없어도 로컬로 진행합니다. 첫 기록 전송이 실패한 채 브라우저 데이터를 지우면 복구할 수 없습니다.

## 게임 접속 QR

[인쇄용 QR 이미지](images/game-qr.png)에는 [게임 접속 주소](https://game.topokids.workers.dev/)가 들어 있습니다. 실제 기기에서 스캔 결과를 확인한 뒤 인쇄하세요.

**QR** 버튼은 시작 화면 오른쪽 위에만 표시됩니다. 다른 휴대폰의 카메라로 스캔하세요. 닫기 버튼, 창 바깥 또는 Esc로 닫을 수 있습니다. 현장 안내판에는 원본의 흰 여백까지 포함하세요.

QR에 운영 주소를 직접 담았습니다. 같은 Worker 이름과 계정 하위 도메인을 유지하고 `workers.dev` 경로를 공개해 두면 재배포 후에도 그대로 쓸 수 있습니다. 기존 Worker에 [맞춤 도메인](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)을 연결할 수도 있습니다. 호스트가 바뀌면 이전 주소의 참여 기록은 새 주소에서 복원되지 않습니다. 행사 전에 주소를 하나로 정하고 QR 이미지와 인쇄물을 해당 주소에 맞추세요.

## 현재 배포 방식

[GitHub 저장소](https://github.com/BrokenMental/JavaScript-find-the-real-character)의 `main`에 푸시하면 Cloudflare Workers Builds가 프로덕션 빌드를 실행하도록 구성했습니다. 2026-12-23에 [빌드 성공과 새 버전 생성](https://github.com/BrokenMental/JavaScript-find-the-real-character/runs/158023981590)을 확인했습니다. 주소 변경 후 첫 푸시 전에 게임 Worker의 Settings → Build에서 저장소와 브랜치를 확인하세요.

1. 푸시한 커밋의 GitHub 검사에서 **Workers Builds**가 성공했는지 확인합니다. 검사 상세 링크에서 Cloudflare 빌드 기록을 볼 수 있습니다.
2. [Cloudflare Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)에서 해당 Worker를 선택합니다. **Domains**에서 활성화된 [workers.dev 주소](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)나 연결한 도메인을 확인합니다.
3. 공개 주소에서 최신 게임과 캐릭터가 표시되는지 확인합니다. 스마트폰에서 카드 배치와 결과 복원도 확인합니다.

### 별도 Cloudflare Pages 프로젝트를 만들 경우

아래 절차는 새 Pages 프로젝트를 구성할 때만 사용합니다. 기존 게임을 업데이트할 때는 위의 Workers 연결을 사용합니다.

1. 프로젝트 폴더에서 `git remote -v`로 `origin`을 확인합니다. 새 로컬 저장소에서 원격을 설정할 때는 `git remote add origin https://github.com/BrokenMental/JavaScript-find-the-real-character.git`를 사용합니다. 첫 푸시에는 `git push -u origin main`을 사용합니다. [프로젝트 GitHub 저장소](https://github.com/BrokenMental/JavaScript-find-the-real-character)
2. Cloudflare 대시보드의 **Workers & Pages → Create application**에서 Pages로 이동하고 **Import an existing Git repository**를 선택한 뒤 GitHub 저장소를 연결합니다. [Cloudflare Pages Git 연동 안내](https://developers.cloudflare.com/pages/get-started/git-integration/)
3. 프로덕션 브랜치는 `main`, 프레임워크 프리셋은 없음, 빌드 명령과 루트 디렉터리는 빈칸, 빌드 출력 디렉터리는 `.`로 설정합니다. [Cloudflare Pages 빌드 설정](https://developers.cloudflare.com/pages/configuration/build-configuration/)
4. 배포가 완료되면 `*.pages.dev` 주소를 스마트폰에서 열어 카드 배치와 결과 화면의 새로고침 동작을 확인합니다. [Cloudflare Pages 정적 HTML 안내](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/)
