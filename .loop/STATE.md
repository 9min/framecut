# 176 · 긴 편집본에서 AI에 보낼 컷과 구간 선택

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- AI에 보낼 편집 정보를 전체, 선택한 클립, IN·OUT, 재생 위치 주변 10초씩 또는 현재 프레임으로 좁힌다. 자동 모드에서 길이 제한을 넘으면 범위를 좁혀 전송 전에 다시 보여 준다. 실제 편집은 전체 시퀀스에 적용하기 전에 제안으로 검토한다.
- 9,000컷과 마커 135,000개에서 전체 전송을 막고 선택 영역과 126프레임의 메모를 확인했다. 명시적인 동의 후 모의 서비스에 한 번 요청했으며 적용 후 두 컷 크기는 115%와 100%였다. 전체 마커와 원본 메모 두 개를 유지했다.
- 단위 검사 259개, 브라우저 등 14개 작업과 MCP 212건을 통과했다. Codex와 Claude는 로컬 모의 응답으로 검사했다.

로컬 증거는 `.loop/evidence/176/`에 저장했다.

## 이어서 확인할 작업

대형 프로젝트를 MCP로 조회할 때도 연결을 유지하며 클립, 원본, 마커와 검토 메모를 원하는 만큼씩 읽을 수 있도록 한다.

`RUN=agent-scope npm run test:browser -- agent-context agent agent-stream mcp`
