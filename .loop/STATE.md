# 102 · 대사 자막 기준 음악 덕킹과 음량 키프레임

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 음악을 선택하고 자동 덕킹에서 자막 트랙을 고르거나 빠른 명령 `T1 기준 덕킹 -9dB`를 실행한다. MCP editor_analyze에서도 같은 T1~T8 트랙을 받는다.
- 숨김 트랙의 대사도 사용하며 꺼 둔 항목과 빈 자막은 제외한다. 음원을 읽지 않고 겹치는 구간만 계산하고 짧은 쉼을 연결한다. 자막에 포함된 제목·효과음 설명도 반영되므로 대사 트랙을 고른다.
- 단위 123개, Chrome 10건, MCP 107회 통과. 자막 3개를 2구간으로 연결한 8개 키를 되돌리고 다시 적용했다. 48kHz WAV의 다섯 표본은 −9dB, 밖의 다섯 표본은 0dB 변화였다. 기존의 음량 기반 테스트도 열 구간 모두 −12dB를 유지했다.

로컬 증거는 `.loop/evidence/102/`에 저장했다.

## 이어서 확인할 작업

재생 중 100회 선택에서 프레임 간격이 늘어나는 원인을 재현하고 완화한다.

`RUN=duck npm run test:browser -- duck-captions duck mcp`
