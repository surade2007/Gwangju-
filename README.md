# 광주 귀가 환승 안내

금요일 동탄역 → 광주송정역 열차 도착 후, 화정남초등학교 정류장까지 탈 수 있는 버스를 알려주는 휴대폰용 웹앱.

## 구성
- `worker.js` : Cloudflare Worker 중계 서버 (대시보드에 통째로 복사·붙여넣기)
  - API 키는 코드에 없음. Worker 환경변수 `KAKAO_REST_KEY`, `DATA_GO_KR_KEY` 로 등록
- 웹페이지(GitHub Pages) : 2단계에서 추가 예정

## 1단계: Worker 테스트 경로
| 주소 | 확인 내용 |
|---|---|
| `/` | 테스트 메뉴 |
| `/test/env` | 키 2개가 등록됐는지 (값은 안 보임) |
| `/test/kakao-place?q=광주송정역` | 카카오 장소검색 (좌표) |
| `/test/kakao-route` | 카카오 대중교통 경로 (광주송정역 → 화정남초) |
| `/test/bus-stops?q=화정남초` | 광주 BIS 정류장 ID 찾기 |
| `/test/bis-probe` (또는 `?base=주소`) | 광주 BIS 접속 진단 |
| `/test/bus-arrive?id=정류장ID` | 광주 BIS 실시간 도착정보 |
| `/test/train?no=열차번호&date=YYYYMMDD` | 코레일 열차운행정보 (기본: 어제) |
| `/test/train?op=plan` | 코레일 열차운행계획 (기본: 오늘) |
