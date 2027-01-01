# 182 · 타임라인에서 페이드 길이를 듣기 전에 파형과 함께 조절

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 잠기지 않은 클립 하나를 고르면 파형에 손잡이가 나타난다. 선택 중인 곡선과 파형을 보며 양쪽 길이를 바꾸고 마커, 컷 또는 헤드에 맞춘다. 드래그 종료 시 한 번 적용한다.
- 타임라인 60프레임의 마커에 맞춰 인 길이를 정하고 S자 75프레임으로 조정했다. 아웃 길이는 드래그, Esc, 실행 취소와 재실행, 방향키와 Shift를 사용해 41프레임으로 조절했다. 다시 열어 두 길이와 10초의 영상 길이를 확인하고 트랙 잠금도 검사했다.
- 단위 검사 270개와 브라우저 등 15개 작업에서 페이드, 트랙 이동, 배속 조절, 중첩 시퀀스와 재생 중 편집을 확인했다.

로컬 증거는 `.loop/evidence/182/`에 저장했다.

## 이어서 확인할 작업

출력 중 탭이 닫혀도 원래 컷과 설정으로 작업을 다시 시작하는 복구 기능을 추가한다.

`RUN=handles npm run test:browser -- fade-handles fade-shapes crossfade stretch-edge`
