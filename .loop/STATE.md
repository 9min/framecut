# 042 · 소스 편집, 후속 대화와 재생 중 선택

현재 컴퓨터의 로컬 Chrome 개발판이다. 이번 세션에서만 개발을 반복했다. 개발 작업 예약, 원격 배포, 유료 호출, 사용자 AI 설정 변경은 없다. 제공한 로컬 실행 파일은 사용자가 직접 여는 방식이다.

## 실행과 재현

- macOS에서는 프로젝트 루트의 `Framecut.command`를 직접 열거나 `npm run dev`로 [Framecut](http://127.0.0.1:5180/)을 연다. 소스 ZIP을 새로 풀었다면 Node.js 24에서 `npm ci`로 시작한다.
- 사용자는 [편집 가이드](../docs/EDITING.md)와 [AI 연결](../README.md#편집-명령과-ai)을 참고한다. `042/Dolomiti.framecut`은 **프로젝트 → 백업 복원**에서 열 수 있다.
- 다음에 검증할 때 기존 기록을 덮어쓰지 않도록 새 RUN 번호를 준다. `RUN=043 npm run check`는 린트·단위·타입·빌드·소재 생성과 Chrome 과제를 실행한다. Chrome, ffmpeg, ffprobe가 필요하다. 이 Mac의 로컬 Whisper를 포함하려면 `FRAMECUT_TEST_WHISPER=1 RUN=043 npm run check`를 실행한다.
- 같은 회차로 `RUN=043 npm run bench:full`을 단독 실행한 뒤 `RUN=043 npm run report`로 결과를 확인한다. 회차별 증거는 `.loop/evidence/` 아래에 둔다. 재생 중 선택만 검사하려면 소재 준비 후 `RUN=043 npm run test:browser -- live`를 사용한다.

## 검증 기록

- `042/check.log`와 `suite.json`에서 단위 검사 29개 및 Chrome 과제 35개가 통과했다. `production/verify.json`과 `production/restored.json`은 정적 빌드에서 편집·저장·복원 후 독립 검증한 결과다.
- `042/verify.json`에서 M1은 540프레임 위치 일치, 자막 210~269번, B −6.002~−5.999dB, 음향과 플래시 신호의 중심 오차 최대 0.04ms였다. `retime.json`의 가속·역재생·정지 검사는 510프레임, 신호 20개, 오차 최대 0.05ms였다.
- `042/tour.json`의 33개 작업으로 만든 여행 필름은 5개 전환과 자막 4개다. 새 브라우저에 복원한 뒤 영상 30초 900프레임, AAC 48kHz 30.036초로 출력했다. `range.json`의 별도 UHD 구간은 58프레임이다.
- `042/large.json`의 1시간 1,000컷 확대 p95는 20.9ms, `gestures.json`의 정지 중 분할·취소 p95는 21.8ms, `live.json`의 재생 중 100회 선택 p95는 23.5ms였다. 261프레임 재생 중 누락과 오디오 예약 지연은 0이었다.
- `042/proxy.json`의 4K 합성 소스 6초에서 탐색 25회 p95는 원본 185.2ms, 프록시 33.9ms였다. 1080p 출력은 디코딩 결과가 일치했다. `sdk.json`에서 별도 OTIO 0.18.1 SDK로 두 형식의 540프레임 컷을 확인했다.
- `042/tools.json`은 실제 로컬 MCP 호출 41건이다. `agent.json`은 Codex·Claude 모의 응답이다. `voice.json`은 음성 합성으로 만든 한국어 두 문장을 로컬 모델로 인식한 결과다.

- `042/full.json`과 `checks.json`은 Apple M5 Pro 48GB, macOS 26.4, Chrome 159 헤드리스 결과다. 2×1080p30·자막·두 오디오·12컷으로 60초씩 세 번 진행했다. 5,400/5,400장 캔버스 제출, 최장 간격 56.7ms, 오디오 예약 지연 0회였다. 매회 탐색 50회 p95는 64.5·66.8·52.1ms다. 화면 출력과 스피커 지연, 가속기 사용 여부는 별도로 측정하지 않았다.
- 성능 차트는 `042/performance.html`, 예제는 `042/Dolomiti.mp4`, 소스와 정적 배포 ZIP은 같은 회차 폴더에 있다. 원본과 프로젝트를 보관할 때는 `.framecut`을 사용한다.

## 남은 범위

[작업 순서](BACKLOG.md)에 이어서 진행할 검증 조건을 기록했다. 우선 과제는 실제 편집 동작 중 재생 유지, 트랙 확장, 속도 변환 시 음높이 유지다. 실계정 응답·유료 영상 생성·실제 제작자 평가는 확인하지 않았다.
