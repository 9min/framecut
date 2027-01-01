# 159 · 영상과 조정 레이어에 혼합 모드 16종과 불투명도 적용

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 영상·사진·중첩 및 조정 레이어의 합성에서 표준을 포함한 16개 모드를 고른다. 불투명도는 시간별로 조절할 수 있다. 속성 붙여넣기, 로컬 채팅, MCP의 change.patch.blend를 연결했다. 중첩 안에서만 혼합하고 디졸브 양쪽은 같은 아래 화면과 먼저 합성한다.
- 단위 테스트 224개, 브라우저 등 28개 작업과 MCP 183건을 통과했다. 모드마다 표본을 Canvas 기준값과 대조했다. 투명한 중첩의 전환과 조정 레이어 50% 결과가 기대한 값과 같았다. 곱하기에서 스크린으로 디졸브한 60fps MP4의 60프레임에서 한 지점의 채널별 오차는 최대 4/255였다.

로컬 증거는 `.loop/evidence/159/`에 저장했다.

## 이어서 확인할 작업

전체 회귀 검사와 OTIO 호환을 다시 확인한다. 멀티캠과 중첩에서 동일 원본을 공유할 때 색 보정을 유지하는 방법도 검토한다.

`RUN=mix npm run test:browser -- blends adjustment nested-transition mcp`
