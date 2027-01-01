# 146 · 선택한 컷의 효과와 길이를 유지하며 새 원본으로 교체

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 선택한 컷의 ID와 타임라인 범위, 보정, 전환, 속도, 키프레임과 페이드 위상을 유지한다. 영상과 정확히 연결된 오디오는 함께 교체한다. 일반 구간에서는 원본 IN 기준 또는 재생 헤드에 맞춰 새 촬영본의 시작을 계산한다.
- 단위 197개와 브라우저 등 16개 작업, MCP 164회 통과. 300프레임 중 가운데 120장을 교체했다. 다시 열고 MP4 전체 번호, 음향 주파수, 원본 60번과 타임라인 90번의 일치, 390px 폭에서의 표시를 확인했다. 주요 JavaScript가 500.18kB여서 다음 회차에 연결 코드를 분리한다.

로컬 증거는 `.loop/evidence/146/`에 저장했다.

## 이어서 확인할 작업

MCP 연결이 대기 중에 프로젝트가 바뀌면 종료하고 필요한 화면 모듈의 첫 전송을 줄인다.

`RUN=swap npm run test:browser -- replace-source fit-source match takes mcp`
