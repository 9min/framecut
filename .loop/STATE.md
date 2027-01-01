# 185 · 스테레오 인터뷰의 마이크를 좌우 두 트랙으로 분리

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 소스의 두 채널을 좌우로 나눠 타임라인의 독립 트랙에서 자르고 레벨을 편집한다. 두 마이크는 모두 가운데로 출력한다. 원래 영상은 남겨 두고 내장 소리를 끈다.
- 테스트 녹음에서 왼쪽만 6dB 낮춘 뒤 WAV를 측정했다. 양쪽 출력 모두 440Hz는 0.1253, 880Hz는 0.0550으로 확인했다. 실행 취소와 새로고침, MCP 미리보기 후 작업 보류를 확인했다.
- 린트·빌드, 단위 테스트 279개와 관련 브라우저 작업 16개를 통과했다. MCP 217회와 프로덕션 빌드를 포함한다.

로컬 증거는 `.loop/evidence/185/`에 저장했다.

## 이어서 확인할 작업

멀티캠에서 원하는 카메라를 따라 녹음이 바뀌는 편집 방식을 검토한다.

`RUN=split-mics npm run test:browser -- split-stereo audio-channels detach mcp`
