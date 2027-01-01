# 214 · 시퀀스 관리와 하위 편집본 독립 복제

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 프로젝트 메뉴에서 시퀀스를 검색하고 미사용 항목과 직접 사용한 부모를 확인한다. 이름 변경은 기존 이름을 그대로 표시한 배치에만 적용한다. 사용자가 따로 붙인 이름을 보존하며 잠긴 배치에 영향을 주면 중단한다.
- 독립 복제는 편집 중인 변경까지 포함하고 공유된 하위 시퀀스를 한 번만 복제한다. 미사용 제거는 다른 곳에서 참조하지 않는 항목만 지운다. 원본 파일과 하위 시퀀스는 남긴다. 채팅·MCP의 `manageSequence`에도 연결했다.
- 단위 340개와 브라우저 등 16개 작업, MCP 호출 244개가 통과했다. 두 단계 중첩에서 사본 두 개를 만들고 제거와 실행 취소를 거쳐 다시 열었다. MP4 240장의 원본 번호를 대조했다.

로컬 증거는 `.loop/evidence/214/`에 저장했다.

## 이어서 확인할 작업

대량 시퀀스에서 미디어 목록의 렌더링 비용과 원본 모니터 진입 응답을 측정한다.

`RUN=catalog npm run test:browser -- sequence-catalog independent sequence-source mcp`
