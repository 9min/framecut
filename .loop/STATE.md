# 124 · 멀티캠 음원과 중첩 교환을 포함한 전체 검사

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- [6548523](https://github.com/9min/framecut/commit/6548523)의 전체 검사에서 단위 169개, Chrome 과제 103개를 통과했다. 로컬 Whisper와 MCP 호출 134회, 가짜 응답을 이용한 채팅 취소·복구를 포함했다. 유료 서비스 연결과 실제 제작자 평가는 별도다.
- 두 1080p 영상과 자막을 재생하며 50번 분할하고 50번 취소했다. 조작 p95 18.5ms, 제출 165장, 누락·오디오 예약 지연 0회, 제출 간격 최대 50.6ms였다. UHD 두 개를 프록시로 읽어 203장을 제출했고 누락·대기열 고갈·오디오 지연이 없었다.
- MP4 540프레임의 번호를 모두 확인했고 클릭음 시각 차이는 최대 0.04ms였다. OpenTimelineIO SDK 0.18.1로 OTIO와 EDL 540프레임, 중첩 2단계 240프레임을 읽었다. 영상과 검증 증거는 로컬에 보관했다.

로컬 증거는 `.loop/evidence/124/`에 저장했다.

## 이어서 확인할 작업

60fps 원본의 모든 화면을 미리보기에서 구분하고 편집 시각과 자막·효과의 위치는 30fps로 유지한다.

`RUN=full FRAMECUT_TEST_WHISPER=1 npm run check`
