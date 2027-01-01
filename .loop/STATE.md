# 177 · MCP에서 대규모 편집본과 적용 전 제안을 구간별로 조회

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- MCP의 editor_page는 프로젝트 ID와 리비전으로 페이지 간 일관성을 지킨다. 지정한 시간 구간 또는 ID의 내용과 적용 전 제안을 나누어 읽는다. 적용 직후에는 선택된 클립의 총 개수와 일부 ID를 제공한다.
- 컷 9,000개와 마커 135,000개에서 마지막 클립을 골라 화면 크기를 100%에서 115%로 변경하고 마커는 마지막 지점을 포함해 67,501개로 줄였다. 편집 전 리비전 요청은 거절하고 연결을 유지했다. 이번 15회 호출에서 가장 큰 응답은 25,630바이트였다.
- 단위 검사 261개, 브라우저 등 15개 작업, 기존 MCP 212건과 대형 프로젝트 15건을 통과했다.

로컬 증거는 `.loop/evidence/177/`에 저장했다.

## 이어서 확인할 작업

전체 회귀 검사와 OpenTimelineIO 대조, 정적 빌드와 검증 보고서의 압축 파일을 확인한다.

`RUN=pages npm run test:browser -- mcp-pages mcp connection`
