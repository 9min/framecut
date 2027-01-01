# 137 · 색 보정과 3D LUT를 켠 1080p 재생 성능 검사

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 정적 웹 빌드에서 1080p30 두 영상, 소리와 자막 위에 V3 조정 레이어, 다섯 가지 색 보정과 17³ LUT를 적용한다. 보정 픽셀을 확인하고 50곳을 탐색한 다음 60초를 재생한다.
- 한 차례 측정에서 1,800장 제출, 누락 0장, 최장 간격 39.8ms, 영상 고갈 및 오디오 예약 지연 0회, 탐색 p95 34.0ms였다. 합성 원본과 전경 탭 기준이다.

로컬 증거는 `.loop/evidence/137/`에 저장했다.

## 이어서 확인할 작업

소스 모니터의 3점·4점 편집을 적용한 뒤 실제 원본 번호와 소리의 정렬을 확인한다.

`RUN=grade npm run bench:grade`
