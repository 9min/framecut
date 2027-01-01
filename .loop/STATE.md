# 205 · 재생 중 이퀄라이저 드래그와 Esc 취소

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 재생 중 이퀄라이저 그래프와 슬라이더를 끌면 현재 소리를 바로 들어 볼 수 있다. Esc는 원래 값으로 되돌리고 손을 떼면 변경 이력 하나만 남긴다.
- 700 Hz 신호를 넣고 원음, −10 dB, 취소, −6 dB, 확정, 원음 비교, 효과 복귀 순서로 출력 피크 0.670, 0.212, 0.670, 0.336, 0.336, 0.670, 0.336을 확인했다. 비디오 디코더 설정 1회, 빠진 화면과 음향 버퍼 고갈 0회를 기록했다.
- 단위 319개와 브라우저 11개 작업을 통과했다. 신호 세기는 실시간 출력 표본의 절댓값 기준이다.

로컬 증거는 `.loop/evidence/205/`에 저장했다.

## 이어서 확인할 작업

여러 영상에 동시에 적용할 수 있는 비네팅과 그라데이션 마스크를 조정 레이어에 추가하고 안팎 및 경계를 검증한다.

`RUN=eq-live npm run test:browser -- live-equalizer equalizer live-fader live-mix`
