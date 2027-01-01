# 101 · AI 답변 작성 상태·중단과 최종 편집 승인

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 로컬 서버와 브라우저 사이에 줄 단위 JSON 응답을 추가했다. 전송 전 검토와 적용 전 확인을 유지한다. 부분 텍스트는 설명만 표시하고 지시나 편집 이력에 넣지 않는다.
- Codex는 CLI JSON 이벤트에서 답변이 마지막에 도착할 수 있다. Claude는 SDK의 텍스트 조각을 받는다. 클립 선택·재생 위치·편집본이 바뀌거나 요청을 중지한 경우 응답을 폐기한다. 기존 JSON 연결도 처리한다.
- 단위 122개, Chrome 8건과 MCP 106회가 통과했다. 로컬 HTTP에서 모의 공급자로 중단 신호, 잘린 UTF-8, 검증 실패, 위치 변경 후 거절, 승인·취소와 기존 형식을 확인했다. 유료 모델 호출이나 계정별 품질 확인은 하지 않았다.

로컬 증거는 `.loop/evidence/101/`에 저장했다.

## 이어서 확인할 작업

대사 자막 기준 덕킹과 저장한 음량을 비교하고 긴 프레임 제출 간격을 추적한다.

`RUN=stream npm run test:browser -- agent-stream agent mcp`
