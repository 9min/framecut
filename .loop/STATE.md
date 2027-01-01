# 162 · 소스 모니터에서 원본 색 보정 전후 비교와 적용

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 소스 모니터의 원본 색 보정에서 영상·사진 원본을 타임라인에 놓기 전에 적용 전후로 비교한다. 별도 슬라이더에서 영상의 확인 지점을 바꾸고 MCP `open_source`의 `colorFrame`으로 확인할 프레임을 지정한다.
- 단위 검사 227개와 브라우저 등 17개 작업, MCP 187건이 통과했다. 아직 배치하지 않은 원본에서 RGB [148,56,45]를 50% 밝기로 보정한 화면과 새 컷의 값은 [74,28,22]로 같았다. 비교 창 안의 위치 변경과 단축키 이후에도 IN 45, OUT 120, 위치 119를 보존했다. 사진과 보정 해제도 확인했다.

로컬 증거는 `.loop/evidence/162/`에 저장했다.

## 이어서 확인할 작업

재생을 멈춘 뒤 역방향과 고속으로 앞뒤 컷을 확인하는 셔틀 재생을 구현하고 전환, 컷, 입력과 동작을 검증한다.

`RUN=monitor npm run test:browser -- source-monitor-color source-color source mcp`
