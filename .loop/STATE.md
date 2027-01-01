# 145 · 속도 조절과 9,000컷 편집 통합 검사

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- `70d547d`에서 로컬 음성 인식을 포함해 단위 테스트 194개와 브라우저 등 118개 작업을 통과했다. MCP 도구 호출 162회와 OpenTimelineIO SDK 0.18.1의 EDL, 중첩 2단계와 두 번째 배치의 30프레임 트림도 확인했다.
- 재생 중 분할과 실행 취소 100회의 응답 p95는 16.2ms였다. 프레임 162장을 제출했고 누락과 오디오 예약 지연은 0회였다. 9,000컷 프로젝트에서 480곳의 탐색에 사용한 영상 샘플 1,573장을 모두 반환했다.

로컬 증거는 `.loop/evidence/145/`에 저장했다.

## 이어서 확인할 작업

소스 모니터에서 효과를 유지한 교체와 MCP 연결 취소를 반영한다.

`FRAMECUT_TEST_WHISPER=1 RUN=all npm run check`
