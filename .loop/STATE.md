# 136 · 색 보정 및 화이트 밸런스 통합 검사

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 0a41d51에서 로컬 음성 인식을 켜고 정적 빌드와 단위 테스트 185개, 브라우저 등 112개 작업을 모두 통과했다. MCP 154회, 화이트 밸런스, 중첩 시퀀스와 멀티캠, 덕킹, 내보내기 및 재연결을 포함한다.
- OpenTimelineIO 0.18.1에서 EDL과 OTIO를 읽었다. 깊이 2인 240프레임 중첩 결과의 첫 배치는 0부터 120프레임, 두 번째는 150부터 90프레임이며 원본 시작점 30을 확인했다.

로컬 증거는 `.loop/evidence/136/`에 저장했다.

## 이어서 확인할 작업

색 보정 부하를 추가해 1080p 재생을 측정하고 구간 맞추기와 소수점 속도를 적용한다.

`FRAMECUT_TEST_WHISPER=1 RUN=all npm run check`
