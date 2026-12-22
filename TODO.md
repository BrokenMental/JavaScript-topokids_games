# 진행 상태

[공통 개발 사전 조회 지침 최신화](todo_logs/todo_log_2026-12-21.md#공통-개발-사전-조회-지침-최신화)

[프로젝트별 파일 저장 지침](todo_logs/todo_log_2026-12-18.md#프로젝트별-파일-저장-위치)

[외부 도구와 의존성 보안 지침 적용](todo_logs/todo_log_2026-12-18.md#외부-도구와-의존성-보안-지침) · [의존성 보안 점검](todo_logs/todo_log_2026-12-18.md#외부-의존성-보안-점검-결과)

- [5라운드 게임](todo_logs/todo_log_2026-12-12.md)에 [이름 퀴즈, 조각 맞추기, 클리어 폭죽과 탈락 연출](todo_logs/todo_log_2026-12-23.md#이름-퀴즈와-조각-맞추기-및-결과-연출) 적용. 그림 9·12장, 이름 5개, 조각 20·25개. [미리보기 3·3·2.5·2·1.5초, 탐색 각 5초](todo_logs/todo_log_2026-12-23.md#카드-확대와-캐릭터별-무작위-힌트).
- [캐릭터별 폴더](todo_logs/todo_log_2026-12-23.md#캐릭터별-폴더-전환과-시작-로고)의 이름과 좌표는 `GAME_CONFIG.characters`에서 관리.
- [시작 화면 디자인과 결과 로고](todo_logs/todo_log_2026-12-23.md#시작-화면-디자인과-결과-로고) 적용. 시작·클리어·탈락에서 같은 로고 사용.
- [키보드 버튼과 딸깍 효과음](todo_logs/todo_log_2026-12-23.md#키보드-버튼과-딸깍-효과음) 적용. 시작 제목 단색 처리와 5초 규칙 강조. HTML, 로고 PNG, 캐릭터 WebP 5장 합계 272,901바이트.
- [무작위 출제](todo_logs/todo_log_2026-12-23.md#부분-힌트와-무작위-출제), [흰 배경과 정답 한 장](todo_logs/todo_log_2026-12-23.md#정수-카운트다운과-정답-중복-방지), [플레이 화면 중앙 정렬](todo_logs/todo_log_2026-12-23.md#모든-플레이-화면-중앙-정렬) 검증 완료.
- 캐릭터 찾기! 시작 화면에서 부스명 제거. 인스타그램 ID는 비워 둠.
- [로컬 재검증](todo_logs/todo_log_2026-12-23.md#푸시-전-로컬-플레이-검증) 완료. 다음 작업은 배포 요청 시 GitHub에 푸시하고 기존 Cloudflare Workers Builds의 배포 결과를 확인한 뒤 실제 스마트폰에서 카드 배치와 결과 복원을 검증하는 것이다.

## 상세 작업 기록

[README 화면 모음과 문서 정리](todo_logs/todo_log_2026-12-14.md#readme-gallery)

[푸시와 자동 배포 지침 정비](todo_logs/todo_log_2026-12-13.md#push-deployment-guidance)

[2026-12-13 공통 지침과 TODO 점검](todo_logs/todo_log_2026-12-13.md#project-guidance-review)
