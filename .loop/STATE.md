# 155 · 마커와 편집점 탐색, 현재 컷과 선택 항목에서 구간 지정

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- X는 재생 위치에서 꺼진 컷과 조정 레이어, 숨긴 트랙을 건너뛰고 맨 위 영상을 찾는다. Shift+X는 선택과 그룹을 포함한다. Shift+I·O로 양 끝 이동, Alt+X로 구간 해제, Shift+↑·↓로 마커를 찾는다. 채팅과 MCP에서 jump와 mark_range를 사용한다.
- ↑·↓는 매번 전체 컷을 정렬하던 코드를 트랙별 이진 탐색으로 바꿨다. 별도 연산 비교 142,300건에서 모든 위치가 일치했다. 9,000개 컷에서 인덱스를 만든 뒤 두 번 이동할 때 읽는 시작점 수를 단위 테스트로 확인한다.
- 단위 테스트 214개, 브라우저 등 13개 작업과 MCP 178건을 통과했다. 백업 복원 코드를 필요할 때 로드한다. 정적 빌드에서 모듈을 차단했을 때 기존 컷 6개가 유지됐고 다시 연결한 후 540프레임을 복원하고 MP4로 저장했다.

로컬 증거는 `.loop/evidence/155/`에 저장했다.

## 이어서 확인할 작업

여러 트랙의 빈 구간을 확인하고 동기를 유지하며 한 번에 제거하는 작업을 검토한다.

`RUN=nav npm run test:browser -- navigation dense-timeline view-commands mcp`
