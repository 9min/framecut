# 172 · 긴 시퀀스에서 마커 표시와 탐색, 드래그 최적화

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 마커가 200개를 넘으면 화면 주변 지점만 찾고 가까운 마커는 묶어 표시한다. Shift+↑·↓ 이동과 드래그 맞춤에서는 개별 지점을 유지한다. 최대 확대에서 6px 차이가 9px로 반올림돼 자석 맞춤이 풀리던 문제를 수정했다.
- 단위 검사 251개와 브라우저 등 18개 작업을 통과했다. 5시간 시퀀스의 마커 135,000개를 1440×900에서 90개 묶음으로 나타냈다. 최대 확대 후 끝 지점에서 38개 마커를 표시했고, 이동·맞춤·실행 취소를 확인했다.
- 기존 빌드와 React를 분리한 빌드를 5회씩 3차례 번갈아 열었다. 로컬 Chrome에서 첫 영상 표시 시간의 중앙값이 184.9ms에서 140.7ms로 변했다. 수치는 171/startup-paired.json과 성능 문서에 기록했다.

로컬 증거는 `.loop/evidence/172/`에 저장했다.

## 이어서 확인할 작업

이전 커밋과 1시간 시퀀스의 마커 12,000개 표시와 확대 응답 시간을 비교한다. 전체 회귀 검사를 실행한다.

`RUN=marks npm run test:browser -- dense-markers navigation gestures`
