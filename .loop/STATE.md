# 096 · 재생 중 구간과 반복을 바꿀 때 오디오 시계 유지

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 반복 켜기, O, I, 반복 끄기를 48kHz 신호와 화면 속 번호로 검증했다. 최대 저레벨 구간은 87ms에서 1샘플, 최대 화면 간격은 121.1ms에서 50ms로 줄었다. 117장 중 번호 오류와 누락은 없었다. 계측에서 같은 시각이 두 번 올 때 한 블록을 덮어쓰던 오류도 고쳤다.
- MCP로 일반 재생 중 한 프레임 구간까지 옮겼다가 해제했다. 단위 110개와 Chrome 11건, MCP 95회 통과. 기존 컷 편집 100회씩 6번 교차 측정한 결과는 성능 문서에 기록했다.

로컬 증거는 `.loop/evidence/096/`에 저장했다.

## 이어서 확인할 작업

저장소에서 원본 파일이 사라진 경우 첫 화면과 최근 작업 목록에서 재연결한다. 복구 완료 전에는 미디어를 쓰지 않는다.

`RUN=097 npm run test:browser -- relink projects recovery`
