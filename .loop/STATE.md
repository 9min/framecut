# 148 · 촬영본 교체와 연결 복구 통합 검사

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- `a7e701e`에서 로컬 음성 인식을 포함한 단위 테스트 197개와 브라우저 등 120개 작업이 통과했다. MCP 164회, OpenTimelineIO SDK 0.18.1로 중첩과 EDL, 검증 영상의 540장 모두 확인했다.
- 100회 재생 중 편집의 응답 p95는 16.2ms였다. 이때 제출한 165장 중 누락과 오디오 예약 지연은 0회였다. 합성 영상의 짧은 재생을 측정한 값이다.

로컬 증거는 `.loop/evidence/148/`에 저장했다.

## 이어서 확인할 작업

텍스트 탭을 분리한 뒤 단독 자막 검사와 첫 로딩 용량을 확인하고 멀티캠을 일반 컷으로 변환한다.

`FRAMECUT_TEST_WHISPER=1 RUN=all npm run check`
