# 133-duck · 음량 그래프를 불러온 뒤 덕킹 키프레임 검증

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 전체 검사에서 음량 패널을 처음 열자마자 키프레임 개수를 세면 비동기 로드 전이라 0개로 측정됐다. 그래프가 실제로 표시된 뒤 개수와 실행 취소 결과를 검사하도록 수정했다.
- 별도 재검사에서 트랙과 자막 기준 덕킹, 클립 음량, 중첩 음량 4개 작업을 확인했다. 각각 40개와 8개의 키프레임, WAV 기준 −12 dB와 −9 dB, 자막 사이 0 dB를 확인했다. 전체 검사와 추가 검증은 진행 중이다.

로컬 증거는 `.loop/evidence/133-duck/`에 저장했다.

## 이어서 확인할 작업

색온도·색조·노출·명암 조절과 WebGL 2 및 CPU 경로를 비교하고 전체 검사를 다시 실행한다.

`RUN=duck npm run test:browser -- duck duck-captions volume sequence-volume`
