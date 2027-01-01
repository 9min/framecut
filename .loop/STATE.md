# 201 · 기준 컷 앞뒤의 클립을 여러 트랙 또는 한 트랙에서 선택

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- A와 Shift+A로 기준 컷 이후와 이전을 선택한다. 클릭할 때 Shift를 유지하면 한 트랙만 대상으로 삼고 잠긴 트랙에 걸친 그룹은 함께 건너뛴다. 재생 헤드를 옮기지 않고 빈 공간을 기준으로 선택할 수도 있다.
- 브라우저에서 이전 3개와 이후 2개 선택, 한 트랙에서 2개 선택, 이동과 취소, 잠금, 빈 위치, 한국어 편집 명령을 확인했다. MCP `track_select`는 헤드와 지정한 컷을 기준으로 양방향으로 동작했다.
- 린트, 단위 검사 312개, 타입 검사, 빌드와 14개 작업이 통과했다. MCP 230회와 페이지 검사 15회를 포함한다. 단축키 검사는 미리보기 서버가 읽을 배포 빌드가 필요하다.

로컬 증거는 `.loop/evidence/201/`에 저장했다.

## 이어서 확인할 작업

긴 프로젝트에서 수천 개의 클립과 묶음을 선택할 때 반복해서 그룹을 찾는 비용을 측정하고 줄인다.

`RUN=track npm run test:browser -- track-select group track-move`
