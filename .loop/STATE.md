# 186 · 멀티캠에서 카메라를 바꿀 때 내장 마이크도 전환

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- Shift+U에서 화면을 따라 내장 마이크를 전환할 수 있다. 기본은 1번 마이크 고정이다. 녹음이 해당 컷 전체를 덮지 못하면 1번 소리를 사용하며, 둘 다 없으면 무음으로 남긴다. 전환 적용 전 대체와 무음 컷 수를 확인할 수 있다.
- 두 지점 싱크를 적용한 1→2→1번 카메라에서 240프레임과 8개 신호를 대조했다. 최대 중심 시각 오차는 WAV 0.0069ms, AAC 0.0432ms였다. 일반 컷으로 전환한 뒤 디코딩한 단일 채널 PCM 1,536,000바이트가 일치했다. 합성 신호 기준이다.
- 린트·빌드, 단위 테스트 283개와 브라우저 검사 23개가 통과했다. MCP 219회, 중첩 시퀀스, 오디오 분리, 교환과 프로덕션 빌드를 포함한다.

로컬 증거는 `.loop/evidence/186/`에 저장했다.

## 이어서 확인할 작업

멀티캠을 편집하는 중에도 마이크를 골라 듣고 싱크를 눈과 귀로 비교할 수 있게 한다.

`RUN=miccuts npm run test:browser -- follow-camera camera-audio flatten-camera mcp`
