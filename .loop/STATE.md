# 149 · 텍스트 탭을 열 때만 자막 편집기 불러오기

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 텍스트 탭의 편집 UI와 긴 자막 목록을 별도 파일로 옮겼다. 첫 화면에서 요청하지 않는다. 불러오기 실패 후 다시 열어도 선택한 컷, 미디어와 타임라인 변경을 유지한다. 주요 JavaScript는 498.08→493.84kB, gzip 168.20→166.81kB였다.
- 단위 테스트 197개와 브라우저 등 11개 작업이 통과했다. 5천 자막의 16회 검색에서 응답 p95는 20.8ms였다. 로컬 음성 인식과 속도 변경, 다국어 ZIP, SRT와 WebVTT 교환, 실패 후 다시 열기와 모듈 재사용을 확인했다.

로컬 증거는 `.loop/evidence/149/`에 저장했다.

## 이어서 확인할 작업

멀티캠 구간을 실제 촬영본으로 바꿀 때 영상과 소리가 유지되는지 검사한다.

`RUN=text npm run test:browser -- panels captions many-captions languages`
