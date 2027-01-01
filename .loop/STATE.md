# 119 · OTIO에서 중첩된 영상과 연결 음향을 교환

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- OTIO로 단순 컷과 함께 중첩된 영상과 음향, 내부 마커, 빈 구간, 자른 배치를 유지한다. 원래 공유하던 배치 중 외부에서 내용이 바뀐 것만 별도 시퀀스로 불러온다. EDL의 V1 중첩은 먼저 펼쳐야 한다.
- 2단계 중첩을 두 번 배치하고 두 번째 앞부분을 잘랐다. 독립 OpenTimelineIO SDK 0.18.1에서 시작점·원본 시작·길이가 각각 (0, 0, 120), (150, 30, 90)이었다. 다시 열어 출력한 MP4 240장 모두 원본 번호가 같았고 48kHz 스테레오 PCM의 384,960개 좌우 쌍이 일치했다. 내부 컷을 삭제했을 때 두 배치에 모두 반영됐다.
- 단위 164개와 Chrome 14개 과제를 통과했다. 기존 540장 EDL과 OTIO, 다중 트랙도 SDK로 열었다. 외부 편집기별 지원 범위와 믹스, 자막과 색 보정은 별도로 확인해야 한다.

로컬 증거는 `.loop/evidence/119/`에 저장했다.

## 이어서 확인할 작업

최초 화면에서 사용하지 않는 믹서와 소스 모니터를 나누어 로딩 성능과 재시도를 검증한다.

`RUN=nested npm run test:browser -- nested-otio tracks exchange`
