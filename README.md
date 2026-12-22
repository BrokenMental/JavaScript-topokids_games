# 캐릭터 찾기!

캐릭터 일부를 1.5~3초간 보고 5초 안에 해당 캐릭터를 고르는 모바일 게임입니다. 시작할 때 정답 5종의 순서를 섞어 한 판에 한 번씩 출제합니다. 캐릭터별로 지정한 위치 중 한 곳을 무작위로 골라 컬러 힌트를 보여줍니다. 기록에는 찾는 시간만 합산합니다.

HTML·CSS·JavaScript는 `index.html` 하나에 담겨 있으며 시스템 폰트를 사용합니다.

<p align="center">
  <a href="docs/readme/start.png"><img src="docs/readme/start.png" width="185" alt="시작 화면"></a>
  <a href="docs/readme/target.png"><img src="docs/readme/target.png" width="185" alt="캐릭터 일부 힌트"></a>
  <a href="docs/readme/preview.png"><img src="docs/readme/preview.png" width="185" alt="첫 라운드 카드"></a>
</p>

첫 라운드 예시입니다. 힌트와 어울리는 캐릭터를 아홉 장 중에서 찾으세요.

| 라운드 | 카드 수 | 열 × 행 | 힌트 범위 | 미리보기 |
| --- | --- | --- | --- | --- |
| 1 | 9장 | 3 × 3 | 50% | 3초 |
| 2 | 12장 | 3 × 4 | 45% | 3초 |
| 3 | 16장 | 4 × 4 | 40% | 2.5초 |
| 4 | 20장 | 4 × 5 | 35% | 2초 |
| 5 | 25장 | 5 × 5 | 30% | 1.5초 |

3초 미리보기는 3 → 2 → 1로 표시합니다. 2.5초와 1.5초 미리보기는 처음에만 설정된 소수 시간을 표시하고 이후 정수로 셉니다. 힌트와 카드 배경은 모두 흰색입니다. 정답 캐릭터는 매 라운드 한 장만 나오며 오답만 반복됩니다.

## 로컬 테스트

프로젝트 폴더에서 아래 명령을 실행하고 브라우저에서 `http://localhost:8000`을 엽니다. Python 정적 서버는 로컬 미리보기용입니다.

```powershell
python -m http.server 8000
```

브라우저 개발자 도구에서 세로 화면을 확인합니다. 첫 화면의 이미지 미표시, 라운드별 부분 힌트와 위 표의 카운트다운, 카드가 나타나는 순간에 시작하는 5초 타이머를 확인합니다. 클리어, 오답, 시간 초과를 각각 테스트하고, 클리어 결과를 새로고침해 통과 시각이 유지되는지 확인합니다. 저장된 통과 시각이 없는 이전 기록과 탈락 결과에는 통과 시각을 표시하지 않습니다.

**다음 참가자 시작**은 결과 화면의 제목(‘게임 클리어!’ 또는 ‘N라운드 탈락’)을 첫 터치부터 10초 안에 10번 터치합니다. 10초가 지나면 다음 터치를 새 1회로 셉니다. 성공하면 이 브라우저의 참여 기록이 지워지고 시작 화면이 열립니다. 공용 기기에서는 결과를 확인한 뒤 이 동작을 사용합니다. 동작을 아는 참가자도 자신의 브라우저에서 초기화할 수 있습니다.

**개발자 도구로 초기화**하려면 해당 주소의 콘솔에서 아래 코드를 실행합니다. 참여 기록은 브라우저 프로필과 사이트 주소(origin)별로 저장됩니다.

```js
localStorage.removeItem('illustration-fair-game-result-v1');
location.reload();
```

## 게임 설정과 이미지

`index.html`의 `GAME_CONFIG`에서 인스타그램 ID(`instagramId`), 진행 순서별 미리보기 시간(`previewSeconds`), 라운드 제한 시간(`roundSeconds`), 카드 수(`roundCardCounts`)를 수정할 수 있습니다. 인스타그램 ID를 비우면 화면에서 숨깁니다.

`hintCenters`는 폴더마다 지정한 힌트 중심 좌표 목록입니다. 예를 들어 첫 세트는 초록 개구리의 눈, 입, 배 중 한 곳을 보여줍니다. 왼쪽 위를 기준으로 가로와 세로 위치를 각각 0~1로 입력합니다. 그림을 교체하면 마지막 단계에서도 눈이나 방울 같은 특징이 보이는지 확인합니다. `hintSizes`는 실제 진행 순서에 따라 정사각형 힌트 한 변을 원본의 짧은 변 대비 위 표의 비율로 줄입니다.

각 폴더에 목표 캐릭터 한 장과 오답 이미지 네 장을 넣습니다. 파일명은 모든 폴더에서 같고, `target.webp`의 캐릭터는 라운드마다 다르게 준비합니다.

정답 캐릭터의 다른 포즈나 색상 변형도 같은 세트의 오답에 넣지 마세요. 게임은 흰 배경의 128×128 영역에 그린 픽셀이 정답과 완전히 같은 이미지를 오답 후보에서 제외합니다. 모든 후보가 제외되면 해당 세트는 텍스트로 표시합니다.

| 세트 | 폴더 | 정답 | 오답 |
| --- | --- | --- | --- |
| 1 | [images/round-1](images/round-1/) | `target.webp` | `dummy1.webp`, `dummy2.webp`, `dummy3.webp`, `dummy4.webp` |
| 2 | [images/round-2](images/round-2/) | `target.webp` | `dummy1.webp`, `dummy2.webp`, `dummy3.webp`, `dummy4.webp` |
| 3 | [images/round-3](images/round-3/) | `target.webp` | `dummy1.webp`, `dummy2.webp`, `dummy3.webp`, `dummy4.webp` |
| 4 | [images/round-4](images/round-4/) | `target.webp` | `dummy1.webp`, `dummy2.webp`, `dummy3.webp`, `dummy4.webp` |
| 5 | [images/round-5](images/round-5/) | `target.webp` | `dummy1.webp`, `dummy2.webp`, `dummy3.webp`, `dummy4.webp` |

새로고침하면 기본값 `useImages: 'auto'`가 각 라운드 폴더를 확인합니다. 해당 폴더의 다섯 파일이 모두 열리면 라운드 직전에는 목표를, 플레이 중에는 같은 폴더의 카드 이미지를 표시합니다. 일부 파일이 없거나 손상되면 해당 라운드는 '정답'과 '오답' 텍스트를 사용합니다. 오답 카드가 4장보다 많으면 같은 폴더의 오답을 반복 사용합니다. 파일명을 변경할 때는 `targetImage`와 `dummyImages`를 수정하고, 모든 라운드를 텍스트로 확인할 때는 `useImages: false`로 바꿉니다.

`index.html`과 WebP 25장의 합계를 **1,000,000바이트 미만**으로 유지합니다. 이미지 연결 후 개발자 도구의 Network 탭에서 캐시를 끄고 로드 용량을 확인합니다.

유지보수 시 외부 웹폰트와 JS/CSS 라이브러리를 추가하지 않습니다. 480px 이하 세로 화면의 터치 간격과 여백을 유지하고, 참여 결과와 저장된 통과 시각의 복원 동작을 보존합니다. 다시 도전하기와 공유하기 버튼은 두지 않습니다.

## GitHub와 Cloudflare Pages 배포

1. 프로젝트 폴더에서 `git remote -v`로 `origin`을 확인합니다. 새 로컬 저장소에서 원격을 설정할 때는 `git remote add origin https://github.com/BrokenMental/JavaScript-find-the-real-character.git`를 사용합니다. 첫 푸시에는 `git push -u origin main`을 사용합니다. [프로젝트 GitHub 저장소](https://github.com/BrokenMental/JavaScript-find-the-real-character)
2. Cloudflare 대시보드의 **Workers & Pages → Create application**에서 Pages로 이동하고 **Import an existing Git repository**를 선택한 뒤 GitHub 저장소를 연결합니다. [Cloudflare Pages Git 연동 안내](https://developers.cloudflare.com/pages/get-started/git-integration/)
3. 프로덕션 브랜치는 `main`, 프레임워크 프리셋은 없음, 빌드 명령과 루트 디렉터리는 빈칸, 빌드 출력 디렉터리는 `.`로 설정합니다. [Cloudflare Pages 빌드 설정](https://developers.cloudflare.com/pages/configuration/build-configuration/)
4. 배포가 완료되면 `*.pages.dev` 주소를 스마트폰에서 열어 카드 배치와 결과 화면의 새로고침 동작을 확인합니다. [Cloudflare Pages 정적 HTML 안내](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/)
