# 캐릭터 찾기!

게임 입장 후 다섯 캐릭터의 얼굴과 이름을 익히고, 매 라운드 힌트를 본 뒤 5초 안에 정답을 고르는 모바일 게임입니다. 다섯 친구가 모두 로드되면 7가지 유형을 섞어 한 판에 5가지를 한 번씩 냅니다. 기록에는 보기를 고르는 시간만 합산합니다.

입장 후 [캐릭터 소개](docs/readme/meet.png)에서 **이전**과 **다음**을 눌러 각 친구의 얼굴과 이름을 익힙니다. 마지막 친구에서 **다음**을 누르면 [준비 화면](docs/readme/ready.png)에서 친구들이 이름과 함께 오른쪽에서 왼쪽으로 흐릅니다. 그림은 잠시 멈췄다가 다시 재생할 수 있습니다. 기기의 동작 줄이기 설정을 켜면 모든 친구를 정지 상태로 보여 줍니다. 하단에는 **준비 완료** 버튼만 표시되며 누르면 첫 문제 설명으로 넘어갑니다. 소개와 대기 시간은 기록에서 제외합니다.

문제에 쓰는 그림은 소개한 친구들의 이미지에서 가져옵니다. 각 라운드에서 **문제 시작**을 누르면 힌트가 3초 동안 나옵니다. 힌트가 사라지면 5초 안에 정답을 누르세요. 같은 친구나 이름, 같은 친구의 조각이 여러 개 나오면 **그중 하나만** 고릅니다. 순서 기억하기에서는 5초 안에 전부 차례대로 누릅니다. 같은 친구가 두 번 나오면 **두 번 모두** 누릅니다.

그림·이름·조각 보기는 모두 흰색 카드입니다. ‘게임 시작하기’, ‘준비 완료’, ‘문제 시작’ 버튼은 키보드 키 모양입니다. 정답을 누르면 선택한 카드에 초록색 테두리와 체크 표시가 0.45초간 나타납니다. 이때는 추가 입력을 받지 않고 선택 시간도 멈춥니다.

화면과 게임 로직은 `index.html` 하나에 담겨 있으며 시스템 폰트를 사용합니다. [관리자](#cloudflare-d1-참여-기록-준비)가 4자리 참가 코드를 한 번에 1~10개 발급합니다. 참가자는 발급 후 5분 안에 [개별 QR](#게임-접속-qr)을 스캔하고 **게임 시작하기**를 누르거나, 기존처럼 직접 입력하고 **게임 시작**을 누르세요. [Worker](worker.mjs)가 D1에서 유효 시간과 사용 여부를 확인하고 통과와 탈락을 기록합니다.

코드 배부가 어려울 때는 관리자가 **코드 없이 입장**의 허용 시간을 선택하고 스위치를 누른 뒤 승인하세요. 기본값은 OFF입니다. ON이면 참가자는 게임 페이지에서 **게임 시작하기**만 누르면 됩니다. 10분·30분·1시간을 선택하면 관리자 창을 닫아도 지정 시각에 자동 종료됩니다. 기본 선택은 **직접 끌 때까지**입니다. 다른 브라우저에서 반복 참여가 가능하므로 필요한 동안만 켜 두세요.

<p align="center">
  <a href="docs/readme/start.png"><img src="docs/readme/start.png" width="175" alt="시작 화면"></a>
  <a href="docs/readme/guide.png"><img src="docs/readme/guide.png" width="175" alt="문제 설명과 문제 시작 버튼"></a>
  <a href="docs/readme/target.png"><img src="docs/readme/target.png" width="175" alt="캐릭터 일부 힌트"></a>
  <a href="docs/readme/preview.png"><img src="docs/readme/preview.png" width="175" alt="첫 라운드 카드"></a>
</p>

| 문제 유형 | 3초 힌트 | 5초 동안 선택할 것 |
| --- | --- | --- |
| 그림 찾기 | 캐릭터 일부 | 전체 그림 |
| 이름 보고 찾기 | 이름 | 해당 캐릭터 그림 |
| 이름 맞히기 | 전체 그림 | 이름 |
| 조각 찾기 | 캐릭터 일부 | 같은 친구의 다른 조각 |
| 빠진 이름 찾기 | [이름 없는 얼굴 4개](docs/readme/missing-faces.png) | 그림에 없는 친구의 이름 |
| 빠진 얼굴 찾기 | [그림 없는 이름 4개](docs/readme/missing-names.png) | 이름이 없는 친구의 그림 |
| 순서 기억하기 | [번호와 친구 얼굴을 한 줄에 동시에 표시](docs/readme/sequence-hint.png) | [번호 순서대로 그림 누르기](docs/readme/sequence.png) |

| 라운드 | 일반 보기 수 | 기본 캐릭터 종류 | 그림 힌트 크기 | 순서 기억하기 길이 |
| --- | --- | --- | --- | --- |
| 1 | 9 | 3 | 50% | 2 |
| 2 | 12 | 4 | 45% | 3 |
| 3 | 15 | 5 | 40% | 3 |
| 4 | 20 | 5 | 35% | 4 |
| 5 | 25 | 5 | 30% | 5 |

일반 보기의 가로 칸 수와 세로 줄 수는 3×3, 3×4, [3×5](docs/readme/name.png), 4×5, 5×5입니다. 빠진 친구 문제는 항상 주연 5종을 보기에 포함합니다.

순서 기억하기에서는 ‘캐릭터 5명을 순서대로 눌러요.’처럼 해당 라운드에서 눌러야 할 횟수를 안내합니다. 3초 동안 모든 그림을 왼쪽부터 번호순으로 보여 줍니다. 같은 친구는 최대 두 번 등장하며 연속해서 나오지 않습니다. 힌트가 사라지면 친구마다 한 장씩 있는 보기에서 1번부터 차례대로 누르세요. 위쪽 칸에 맞힌 순서가 쌓이며 잘못 누르면 즉시 탈락합니다. 같은 탭에서 새로고침하면 원래 순서와 이미 입력한 부분, 남은 시간이 유지됩니다.

힌트는 3 → 2 → 1로 표시합니다. 다른 탭에 다녀오거나 새로고침해도 처음 정한 힌트 3초와 선택 5초의 종료 시각이 유지됩니다. 캐릭터 그림은 입장 전에 읽고 보기 카드는 설명 화면에서 미리 그립니다. 조각 찾기는 힌트와 정답 부위가 겹치지 않도록 조각 크기를 최대 35%로 제한합니다.

<p align="center">
  <a href="docs/readme/name.png"><img src="docs/readme/name.png" width="175" alt="이름 고르기"></a>
  <a href="docs/readme/pieces.png"><img src="docs/readme/pieces.png" width="175" alt="조각 고르기"></a>
  <a href="docs/readme/clear.png"><img src="docs/readme/clear.png" width="175" alt="게임 클리어"></a>
  <a href="docs/readme/miss.png"><img src="docs/readme/miss.png" width="175" alt="탈락"></a>
</p>

## 로컬 테스트

관리자와 게임을 함께 시험하려면 Node.js 24.2 이상에서 프로젝트 폴더의 `node tools/local-admin.mjs`를 실행하세요. 터미널에 표시되는 로컬 설정 키로 [관리자 페이지](http://127.0.0.1:8787/admin)에서 테스트용 비밀번호를 정하고 코드를 발급한 뒤 [로컬 게임](http://127.0.0.1:8787/)에서 사용하세요. 메모리 SQLite를 사용해 운영 DB에 연결하지 않습니다. 종료하면 DB가 사라지므로 다시 실행할 때 새 키를 사용하세요. 이전 게임 결과는 브라우저에 남아 있으면 아래 초기화 절차를 따르세요. 시작 화면의 공용 QR은 운영 주소, 관리자 개별 QR은 현재 서버 주소로 연결됩니다. 로컬 QR의 127.0.0.1은 다른 기기에서는 사용할 수 없습니다.

게임만 확인하려면 프로젝트 폴더에서 아래 명령을 실행하고 브라우저에서 `http://localhost:8000`을 엽니다. Python 정적 서버는 로컬 미리보기용입니다.

```powershell
python -m http.server 8000
```

브라우저 개발자 도구에서 가로·세로 화면을 확인합니다. 게임은 화면 높이에 맞춰 배치되며 페이지 스크롤 없이 진행합니다. 짧은 가로 화면에서는 결과를 두 열로 나눕니다. 5라운드 이름·그림·조각 각각 25개와 순서 입력 다섯 칸, 탈락한 문제의 힌트와 선택이 잘리지 않는지 확인합니다.

설명에서 기다려도 카운트다운이 시작되지 않는지, 문제 시작을 누르면 표에 적힌 시간 동안 힌트가 보이는지 확인합니다. 이름 맞히기와 빠진 이름 찾기에서는 이름 보기가 나오면 캐릭터가 사라져야 합니다. 보기 공개와 동시에 5초 타이머가 시작되고 설명과 힌트 시간은 기록에서 빠집니다.

[탈락 화면](docs/readme/miss.png)에는 다섯 친구의 큰 그림과 오른쪽 아래에 **N라운드 탈락** 제목이 표시됩니다. **이번에 진행했던 문제** 아래에 마지막 문제 문장이 나오고 그 밑에 **문제 힌트**와 **내 선택**이 나란히 표시됩니다. 그림과 조각은 실제로 보았던 이미지로, 이름은 글자로 표시합니다. 순서 문제는 전체 순서와 입력한 부분을 번호와 이름으로 표시합니다. 아무것도 누르지 않고 시간이 끝나면 ‘선택 없음’으로 표시합니다. 새로고침하거나 새 개별 QR을 열어도 같은 문제와 선택이 유지됩니다. 탈락 화면에서는 코드를 입력하거나 게임을 다시 시작할 수 없고 새 QR의 코드도 사용되지 않습니다. 이전 버전의 결과에는 저장된 정보만 표시됩니다.

클리어 화면에는 다섯 친구의 큰 그림과 **모든 문제를 맞췄어요!** 제목, 총 소요 시간과 기기 기준 통과 시각이 표시됩니다. **상품을 받아가세요!** 문구는 서버가 클리어 기록을 확인한 뒤에 표시합니다. 서버가 결과 등록을 거절하면 **등록 불가**가 표시됩니다. 이때 상품 안내 대신 운영자 문의 문구를 표시합니다. 정적 미리보기에서는 상품 안내가 없습니다. 문제별 내역은 숨깁니다. 클리어 직후에만 폭죽이 터지며 기기의 동작 줄이기 설정을 따릅니다. 새로고침하면 폭죽 없이 안내와 기록을 복원합니다. 저장된 통과 시각이 없는 이전 기록과 탈락 결과에는 통과 시각을 표시하지 않습니다.

같은 브라우저에서 한 번에 한 탭으로 참여하세요. 다른 탭에서 게임 중이면 새 코드를 사용하기 전에 안내가 표시됩니다. 진행 중 같은 탭에서 새로고침하면 `sessionStorage`에 저장한 단계와 접속 정보를 읽어 코드 재입력 없이 이어갑니다. 같은 이미지가 로드되면 힌트와 보기 순서도 유지합니다. 새로고침 중에도 제한 시간은 계속 흐릅니다. 탭을 닫거나 기기를 바꾸면 진행 복원을 보장하지 않습니다. 클리어와 탈락 화면에서 **인스타그램 방문하기**를 누르면 [토포키즈 계정](https://www.instagram.com/topokki_08/)이 열립니다.

현재 브라우저의 [localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)에 한 건을 보관해 결과와 당시 그림을 복원합니다. [D1 연결](#cloudflare-d1-참여-기록-준비) 후에는 서버 저장 시점의 **참고 순위**와 상위 비율을 표시합니다. 유형에 따라 누르는 횟수가 달라지므로 행사 참고용입니다. 글자 대체 문제가 하나라도 포함되면 참여 기록과 상품 지급 대상은 유지하되 순위와 집계 인원에서는 제외합니다. 유형 정보가 없는 이전 기록은 집계에 포함합니다. 소요 시간을 0.01초로 반올림한 값이 같으면 공동 순위입니다. 128명 중 7등이면 상위 5.5%이며 첫 기록은 1명 중 1등만 표시합니다. 새로고침해도 당시 순위가 유지됩니다. 연결이 끊기면 결과부터 보여주고 서버 저장에 성공하면 순위가 나타납니다. 순위가 없는 이전 결과와 Python 정적 서버에서는 순위를 숨깁니다. 접속 번호는 관리자만 볼 수 있습니다.

결과 저장 중 통신 오류가 발생하면 3초, 5초, 10초 간격으로 다시 전송합니다. **저장 미확인**이 보이면 연결 복구 후 **다시 저장**을 누르세요. 온라인으로 돌아오거나 같은 브라우저에서 새로고침해도 미전송 건을 다시 보냅니다. 기록이 동기화되기 전에 초기화하면 미전송 결과가 사라집니다. 브라우저를 바꿔도 이미 사용한 참가 코드는 거절됩니다. 참가자가 새 코드를 받으면 다시 참여할 수 있습니다. 누가 플레이했는지, 실제로 정답을 골랐는지는 서버가 확인할 수 없습니다. 상품 지급을 기록할 때는 [관리자 안내](docs/knowledge/booth-admin.md#4-배포-후-확인과-현장-사용)에 따라 참가 코드와 기록을 대조하세요.

**다음 참가자 시작**은 결과 화면의 제목(‘모든 문제를 맞췄어요!’ 또는 ‘N라운드 탈락’)을 첫 터치부터 10초 안에 10번 터치합니다. 10초가 지나면 다음 터치를 새 1회로 셉니다. 성공하면 이 브라우저의 참여 기록이 지워지고 시작 화면이 열립니다. 공용 기기에서는 결과를 확인한 뒤 이 동작을 사용합니다. 동작을 아는 참가자도 자신의 브라우저에서 초기화할 수 있습니다.

**개발자 도구로 초기화**하려면 해당 주소의 콘솔에서 아래 코드를 실행합니다. 참여 기록은 브라우저 프로필과 사이트 주소(origin)별로 저장됩니다.

```js
sessionStorage.removeItem('illustration-fair-game-result-v1-run-v1');
sessionStorage.removeItem('illustration-fair-game-result-v1-visit');
sessionStorage.removeItem('illustration-fair-game-result-v1-visit-direct');
localStorage.removeItem('illustration-fair-game-result-v1');
location.reload();
```

## 게임 설정과 이미지

`index.html`의 `GAME_CONFIG`에서 인스타그램 ID(`instagramId`), 준비 화면의 친구들이 한 바퀴 도는 시간(`paradeSeconds`, 기본 12초), 무작위 출제 후보(`questionTypes`), 순서 길이(`sequenceLengths`), 공통 힌트 시간(`previewSeconds`), 라운드 제한 시간(`roundSeconds`), 전체 보기 수(`roundCardCounts`), 보기의 캐릭터 종류 수(`roundVarieties`)를 수정할 수 있습니다. 인스타그램 ID를 비우면 화면에서 숨깁니다.

시작 화면에는 `originals/topokids_v1.png`를 변환한 [토포키즈 로고](images/topokids-v1.webp)를, 클리어·탈락 화면에는 [기존 로고](images/logo.png)를 표시합니다. 설명·힌트·선택 화면에서는 로고를 숨깁니다. 체크무늬 배경은 시작할 때 민트색, 문제를 풀 때와 클리어하면 흰색과 연회색, 탈락하면 빨간색입니다. 브라우저 탭 아이콘은 [쵸리 그림](images/쵸리/character.webp)을 사용합니다. 쵸리 폴더 이름을 바꾸면 `link rel="icon"` 경로도 수정합니다.

### 캐릭터 추가와 교체

시작 화면과 개별 소개, 준비 화면에는 아래 표와 같은 `GAME_CONFIG.characters` 등록 순서로 친구가 나옵니다. 게임의 목표 캐릭터와 문제 유형은 매번 섞습니다.

게임에서 읽는 이미지는 `images/`에 둡니다. 캐릭터마다 폴더 하나를 만들고 모든 라운드에서 같은 `character.webp`를 사용합니다. 로고 PNG 원본과 아래 표의 JPG 5개는 `originals/`에, 구버전 편집용 PNG는 `originals/legacy/캐릭터이름/character.png`에 보관합니다. `originals/`는 Git과 배포에서 제외되므로 별도로 백업하세요.

| 캐릭터 | 폴더 | 원본 | 조각 후보 |
| --- | --- | --- | --- |
| 쵸리 | [images/쵸리](images/쵸리/) | `chori_v2.jpg` | 눈과 머리, 발과 배, 팔 |
| 꾸리 | [images/꾸리](images/꾸리/) | `kkuri_v2.jpg` | 머리와 눈, 볼, 팔 |
| 방울이 | [images/방울이](images/방울이/) | `bang-wool_v2.jpg` | 목줄과 방울, 귀, 수염 |
| 그리미 | [images/그리미](images/그리미/) | `grimi_v2.jpg` | 눈과 볼, 귀, 팔 |
| 두루뭉 | [images/두루뭉](images/두루뭉/) | `durumung_v2.jpg` | 머리, 얼굴 옆선과 눈, 발 |

1. 새 캐릭터는 `images/캐릭터이름/character.webp`로 저장합니다. 이미 배포한 그림을 교체하면 캐시 갱신을 위해 `index.html`의 `loadCharacter`와 탭 아이콘의 버전 값(`?v=2`)을 함께 올립니다.
2. `GAME_CONFIG.characters`에 폴더명과 같은 키를 추가합니다. 예를 들어 `'새친구': [[0.32, 0.25], [0.55, 0.66]]`처럼 적습니다. 브라우저는 설정의 키를 화면 이름과 이미지 경로에 함께 사용합니다. 이름을 바꿀 때는 폴더명과 키를 같이 바꿉니다.
3. 좌표는 왼쪽 위 기준 가로·세로 위치를 0~1로 표시합니다. `hintSizes`는 원본의 짧은 변에 대한 정사각형 조각 한 변의 비율입니다. 캐릭터 외곽을 따라 4라운드 크기에서 서로 겹치지 않는 세 곳을 지정합니다. 5라운드의 작은 조각에도 배경과 윤곽선이 함께 들어오는지 확인합니다. 이미지 가장자리까지 보정한 결과 겹치지 않는 두 곳을 찾을 수 없으면 해당 문제는 전체 그림 찾기로 진행합니다.

게임을 시작하면 캐릭터 목록을 섞어 각 라운드에 서로 다른 기준 캐릭터를 배정합니다. 순서 문제에서는 첫 번째로 등장하는 친구입니다. 다섯 종류를 넘으면 그중 다섯 종류를 뽑습니다. 보기에는 정답과 무작위 오답을 같은 횟수로 넣고 섞습니다. 보기 수가 종류 수로 나누어떨어지지 않으면 나머지 자리를 무작위로 한 장씩 배분합니다. 조각 문제에서 정답의 힌트 부위를 제외한 뒤 후보가 한 곳뿐인 캐릭터가 있으면 모두 한 부위씩 사용합니다.

`useImages: 'auto'`에서는 읽지 못한 이미지와 흰 배경 128×128 픽셀이 완전히 같은 중복 그림을 제외합니다. 같은 캐릭터의 다른 포즈는 자동 구분이 어려우므로 한 캐릭터에 한 폴더만 사용하세요. 그림을 모두 불러오지 못하면 준비된 장수와 순위 제외 안내가 나타납니다. 입장 전에 [그림 다시 불러오기](docs/readme/art-retry.png)를 누르면 빠진 그림만 다시 요청합니다. 정답 후보가 부족하면 남는 라운드를 '정답'과 '오답' 텍스트로 채웁니다. 다섯 친구가 모두 준비되지 않으면 빠진 친구 두 유형을 제외합니다. 순서 문제는 캐릭터가 3~5종일 때만 냅니다. 후보가 두 종류 미만이거나 `useImages: false`이면 전부 텍스트로 진행합니다.

`index.html`과 시작·결과 로고, QR, 캐릭터 WebP 전체 합계를 **1,000,000바이트 미만**으로 유지합니다. 이미지 연결 후 개발자 도구의 Network 탭에서 캐시를 끄고 로드 용량을 확인합니다.

유지보수 시 외부 웹폰트와 JS/CSS 라이브러리를 추가하지 않습니다. 480px 이하 세로 화면의 터치 간격과 여백을 유지하고, 참여 결과와 저장된 통과 시각의 복원 동작을 보존합니다. 결과가 남은 기기에서 다시 참여하려면 [관리자 안내](docs/knowledge/booth-admin.md#4-배포-후-확인과-현장-사용)에 따라 결과를 확인하고 현장 초기화 후 시작 화면에서 입장합니다.

## Cloudflare D1 참여 기록 준비

**배포 전** [D1 준비](docs/knowledge/booth-admin.md#1-d1-준비)에서 `PRAGMA table_info(game_visits);`로 열을 확인합니다. 빈 DB라면 먼저 아래 1단계의 기본 테이블을 만드세요. `question_types`가 없으면 [0002 SQL](migrations/0002_question_types.sql)을, `started_at`이 없으면 [0003 SQL](migrations/0003_started_at.sql)을 각각 한 번만 실행하세요. 이어 [0004 SQL](migrations/0004_clear_standing.sql)에서 `clear_standing`이 없을 때만 첫 줄을 실행하고 두 번째 줄로 `clear_times` 인덱스를 준비하세요. 이전 결과는 그대로 유지되며 유형이 없는 게임은 유형별 통계에서 제외합니다.

서버가 입장을 승인하면 코드는 사용되고 [관리자 화면](docs/readme/admin.png)에 **준비 중**으로 표시됩니다. **준비 완료**를 눌러 첫 라운드 설명에 들어가면 **진행 중**으로 바뀝니다. 시작 시각과 게임 시작 건수는 이 시점부터 기록합니다. 소개 화면이 생략되는 글자 대체 모드도 첫 설명부터 기록합니다.

**[관리자 설정과 현장 운영 순서](docs/knowledge/booth-admin.md)** 문서에서 D1과 Worker 설정을 순서대로 확인하세요.

1. 이미 만든 [D1](https://dash.cloudflare.com/?to=/:account/workers/d1)의 `game-db`에서 Database ID를 [Wrangler 설정](wrangler.jsonc)과 대조합니다. 빈 DB에서는 D1 Console에서 [기본 SQL 전체](migrations/0001_game_visits.sql)를 실행하고 `SELECT COUNT(*) FROM game_visits;`가 0인지 확인합니다. 이전에 테이블을 만들었다면 먼저 [기존 참가 기록 이전](docs/knowledge/booth-admin.md#기존-참가-기록-이전)을 확인하세요.
   자동 종료 기능을 쓰려면 배포 전 최신 SQL에서 `admission_timer`와 `admission_status`를 추가해야 합니다. 이전 버전에서 이미 비밀번호를 등록했다면 같은 SQL로 설정이 유지되며 2단계는 생략하세요.
2. D1 콘솔에서 `SELECT setup_key FROM admin_owner WHERE id = 1;`로 최초 설정 키를 확인합니다. 코드 배포 후 `/admin`에서 [최초 키와 5자 비밀번호](docs/readme/setup.png)를 입력합니다. 이후 [비밀번호만 입력](docs/readme/login.png)합니다. 세션은 8시간 유효하며 연속 5회 인증에 실패하면 해당 IP의 관리자 접근이 차단됩니다. [수동 해제와 복구 절차](docs/knowledge/booth-admin.md)를 참고하세요.
3. Worker의 Settings → Build에서 저장소, 브랜치 `main`과 루트 설정을 쓰는 배포 명령 `npx wrangler deploy`를 확인합니다. [정적 배포 범위](.assetsignore)는 HTML과 게임 이미지로 제한합니다. 푸시와 운영 검증은 요청이 있을 때 진행합니다.

비밀번호를 잊었다면 **`/admin`의 로고를 10초 안에 20번** 누르세요. 로그인 차단 화면에서도 가능합니다. [초기화 창](docs/readme/recovery.png)에 D1 콘솔의 `SELECT recovery_key FROM admission_settings WHERE id = 1;` 결과와 새 비밀번호 5자를 입력합니다. 로컬 시험 서버에서는 실행한 터미널에 `recovery`를 입력하세요. 성공하면 복구 키가 교체되고 모든 관리자 세션이 종료됩니다.

[참가 코드 입력 화면](docs/readme/code.png) · [부스 관리 화면](docs/readme/admin.png) · [미사용 상태 필터](docs/readme/unused.png) · [카운트다운](docs/readme/countdown.png) · [상세 통계](docs/readme/statistics.png) (로컬 시험 데이터)

**참여 관리**에서 [탈락한 문제 유형](docs/readme/lost-type.png)을 필터로 선택하면 해당 유형의 오답과 시간 초과 기록을 봅니다. 미사용 코드의 남은 시간이 1분 미만이면 빨간색으로 표시합니다. **상세 통계**에서는 오늘·전체·지정 날짜의 참여 그래프, 라운드별 탈락, [유형별 출제 횟수와 탈락률](docs/readme/type-stats.png), 클리어 시간, 코드 사용 현황을 확인합니다. [상세 통계 집계 기준](docs/knowledge/booth-admin.md#상세-통계)은 한국 시각을 사용합니다.

![부스 관리 화면에서 코드 발급, 통계, 반복 접속 경고와 참여 내역 확인](docs/readme/admin.png)

접속 번호는 미사용 코드를 포함한 모든 코드 발급과 코드 없는 입장의 공통 순번입니다. 새 참가 코드를 발급해도 기존 참여 기록이나 진행 중인 게임에는 영향이 없습니다. 시작 화면을 열면 IP별 접속 횟수만 집계합니다. 운영 주소와 로컬 8787번 서버에서만 코드 확인과 기록을 사용합니다. 주소 변경 시 `GAME_CONFIG.recordVisits`와 QR을 함께 갱신하세요. 라운드 수나 제한 시간을 바꾸면 Worker와 DB 제약 조건도 확인하세요.

Node.js 24에서 `node --test --test-isolation=none test/worker.test.mjs`로 메모리 SQLite, 관리자 세션과 Worker를 검사할 수 있습니다. 실제 계정에 연결하지 않습니다.

### 무료 한도와 장애 대응

Workers Free 기준 계정의 다른 프로젝트와 일일 사용량을 공유합니다. 하루는 한국 시각 오전 9시에 갱신됩니다. 유료 전환은 하지 않습니다.

| 항목 | 무료 한도 | 초과 시 |
| --- | --- | --- |
| [D1 읽기와 쓰기](https://developers.cloudflare.com/d1/platform/pricing/) | 하루 읽기 500만 행, 쓰기 10만 행 | 일일 한도 갱신까지 쿼리 실패 |
| [D1 저장 공간](https://developers.cloudflare.com/d1/platform/limits/) | DB당 500MB, 계정 총 5GB | 공간을 확보할 때까지 추가 저장 제한 |
| [Workers 동적 요청](https://developers.cloudflare.com/workers/platform/limits/) | 하루 10만 회 | 동적 요청에 1027 오류 가능 |

10개를 일괄 발급하면 한 번의 발급 요청에서 한 INSERT로 10행을 저장합니다. [D1 사용량](https://developers.cloudflare.com/d1/platform/pricing/)에는 인덱스 갱신도 포함됩니다. 화면 갱신은 별도 요청입니다. 만료 여부는 기존 발급 시각으로 계산하므로 만료 때 일괄 쓰기가 발생하지 않습니다.

참가자 한 명은 보통 첫 화면, 입장 방식 확인, 코드 사용, 준비 완료, 결과 저장에 API를 5회 호출합니다. 개별 QR 또는 코드 없이 입장하면 4회입니다. 진행 중 새로고침 시 준비 완료를 다시 알리며 기존 시작 시각을 유지합니다. 코드 발급, 관리자 조회와 재시도도 고려하세요. 참여 관리의 자동 갱신은 기본 30초입니다. 15초, 30초, 1분, 끄기 중 선택하며 브라우저에 설정을 기억합니다. 켜 두면 목록의 코드 만료 시에도 갱신합니다. 끄면 새로고침이나 발급 등 직접 조작할 때 조회하며 만료된 QR 창은 자동으로 닫습니다. 초 단위 카운트다운은 브라우저에서 계산합니다. 상세 통계는 탭을 열거나 기간을 바꾸거나 직접 조회할 때만 6개 집계 쿼리를 실행합니다. 1,000건을 유지한 채 한 시간 동안 열어 두면 30초 주기 통계 집계에만 약 12만 행을 읽습니다. 참고 순위는 새로 클리어할 때 기존 클리어 기록을 읽으므로 누적량이 클 때는 D1 사용량도 확인하세요. 사용하지 않을 때는 로그아웃하세요. 한도 초과나 장애로 서버에 연결할 수 없으면 코드 없는 입장을 포함한 신규 참여·발급·지급·비밀번호 복구가 중단됩니다. 이미 시작한 게임은 로컬에서 마칠 수 있습니다. 미전송 결과는 복구 후 같은 브라우저에서 새로고침하세요.

## 게임 접속 QR

[인쇄용 QR 이미지](images/game-qr.png)에는 [게임 접속 주소](https://game.topokids.workers.dev/)가 들어 있습니다. 실제 기기에서 스캔 결과를 확인한 뒤 인쇄하세요.

관리자는 단건 발급 직후 또는 미사용 코드 옆에서 [QR](docs/readme/pass-qr.png)이나 [크게](docs/readme/pass-number.png)를 누르세요. 개별 QR은 현재 게임 주소 끝에 `#code=0000` 형식으로 코드를 담습니다. 스캔만으로는 소진되지 않습니다. QR을 공유하면 다른 사람이 먼저 쓸 수 있으니 해당 참가자에게만 보여 주세요. 관리자 예시는 로컬 시험용입니다.

시작 화면 오른쪽 위 **QR** 버튼은 참가 코드가 없는 공용 주소를 표시합니다. 다른 휴대폰의 카메라로 스캔하세요. 닫기 버튼, 창 바깥 또는 Esc로 닫을 수 있습니다. 현장 안내판에는 원본의 흰 여백까지 포함하세요.

공용 QR에 운영 주소를 직접 담았습니다. 같은 Worker 이름과 계정 하위 도메인을 유지하고 `workers.dev` 경로를 공개해 두면 재배포 후에도 그대로 쓸 수 있습니다. 기존 Worker에 [맞춤 도메인](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)을 연결할 수도 있습니다. 호스트가 바뀌면 이전 주소의 참여 기록은 새 주소에서 복원되지 않습니다. 행사 전에 주소를 하나로 정하고 QR 이미지와 인쇄물을 해당 주소에 맞추세요.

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
