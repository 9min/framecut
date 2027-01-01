# 147 · MCP 연결 취소와 프로젝트 전환 시 정리

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- MCP 연결 대기 중 취소와 15초 제한, 프로젝트 교체 시 소켓 해제를 처리한다. 화면과 외부 도구를 열 때 불러오고 모듈 요청이 실패하면 다시 시도할 수 있다. 주요 JavaScript는 500.18→498.08kB, gzip 169.16→168.20kB로 줄었다.
- 단위 197개, 브라우저 등 14개 작업과 MCP 164회 통과. 정적 빌드에서 로컬 WebSocket 응답과 코드 로드를 지연시켰다. 모듈이 도착하기 전 취소한 건의 소켓은 0개였다. 대기 중 취소와 연결 후 프로젝트 변경 시에도 각각 서버에서 종료를 확인했다. Codex와 Claude의 모델 응답은 모의 서버로 검사했다.

로컬 증거는 `.loop/evidence/147/`에 저장했다.

## 이어서 확인할 작업

전체 편집기 빌드에서 재생, 주요 편집 동작과 프로젝트 묶음을 검증한다.

`RUN=connect npm run test:browser -- connection mcp host`
