# 100 · 편집·출력 전체 검사와 재생 중 선택 교차 측정

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- a8fd0a7에서 단위 118개, Chrome 80건과 MCP 106회가 통과했다. 로컬 음성 인식, 네 화면 전환과 중첩, 조정 레이어, 원본 재연결과 언어별 출력을 포함한다. 30초 실습 MP4 900장과 백업을 만들었다.
- 검증용 MP4의 540장 모두 일치했고 오디오 클릭의 최대 오차는 0.04ms다. OpenTimelineIO 0.18.1에서 OTIO와 EDL의 540프레임과 컷 경계를 확인했다.
- 첫 재생 중 100회 선택에서 1장 누락이 있어 교차 검사 항목을 추가했다. 이전과 현재 각각 세 번의 p95 중앙값은 18.4ms와 15.8ms다. 여섯 번 모두 제출 누락과 음향 버퍼 부족은 0회였다. 최대 제출 간격 중앙값은 51.5ms에서 64.4ms로 늘었다.

로컬 증거는 `.loop/evidence/100/`에 저장했다.

## 이어서 확인할 작업

모델 응답 중지를 확인하고 출력 간격이 길어지는 시점의 원인을 좁힌다.

`BASE_REF=8dc9901 RUN=repeat npm run bench:recheck -- live`
