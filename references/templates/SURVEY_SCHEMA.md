# 조사 데이터 형식(data.json)

건물 겉모습 조사와 가게 전면 조사가 **같은 형식**을 쓴다. 이 문서가 기준이다. 다른 문서의 필드 이름이 이것과 다르면 이 문서를 따른다.

`work/<조사 담당>/data.json` = 아래 객체 하나. 건물 `id` 는 번호를 적은 지도 그림과 같은 번호다(예: `b00`, `b01` …).
먼저 할 일: `osmdata.js` 의 건물 순서로 번호를 매기고, 번호가 적힌 지도 그림(위가 북쪽)을 한 장 만들어 모든 조사 담당에게 준다.
합치기: `python3 scripts/merge_survey.py game/bldgdata.js work/*/data.json` · 시험: `python3 scripts/tests/test_merge_survey.py`

```json
{
  "meta": { "by": "BD1", "date": "2026-08-14", "sources": ["로드뷰 2026-08", "장소 사진", "장소 목록"], "ops": 68 },
  "buildings": [
    {
      "id": "b25",
      "name": "예시빌딩",
      "levels": 7,
      "facade": { "type": "tile", "color": "#d9d2c5", "accent": "#4a5560", "windows": "band", "notes": "1~2층은 전면 유리" },
      "roof": ["sign", "ac"],
      "entrance": { "dir": "SE", "notes": "가운데 유리 자동문" },
      "signs": { "bands": true, "vertical": true, "density": "high" },
      "shops": [
        { "name": "예시 분식", "floor": 1, "unit": "103호", "dir": "SE", "pos": 0.3, "width": 0.18, "cat": "food", "type": "diner",
          "sign": { "bg": "#ffffff", "fg": "#c0392b", "style": "panel" },
          "ev": "photo", "src": "로드뷰 2026-08, 남동쪽 횡단보도에서", "notes": "차양 있음" }
      ],
      "ev": "photo",
      "src": "로드뷰 2026-08",
      "notes": ""
    }
  ],
  "fronts": [
    { "id": "b25", "name": "", "floor": 1, "dir": "SE", "pos": 0.55, "cat": "cafe", "ev": "category", "src": "장소 목록", "glass": "전면 유리, 검은 창틀", "night": "노란 조명" },
    { "id": "b25", "name": "", "floor": 1, "dir": "SE", "pos": 0.9, "width": 0.1, "type": "parking", "ev": "none" }
  ]
}
```

- `buildings` 와 `fronts` 는 둘 다 없어도 되는 칸이다. 건물만 조사했으면 `buildings` 만, 가게 전면만 조사했으면 `fronts` 만 적는다. 파일을 나눠도 된다.
- `fronts` 의 원소는 `shops` 의 원소와 **같은 형식**이고, 어느 건물인지 `id` 만 더 적는다. 같은 가게(표시 이름과 층이 같다)가 두 곳에 있으면 근거가 좋은 쪽을 바탕으로 합쳐진다.
- 옛 형식(건물 객체의 배열만 있는 파일)도 그대로 읽는다.

## 조사 정보(meta)

| 칸 | 값 |
|---|---|
| `by` | 조사 담당. 없으면 파일이 든 폴더 이름 |
| `date` | 본 날짜 `YYYY-MM-DD` |
| `sources` | 본 곳의 목록. 촬영 연월을 함께 적는다(`"로드뷰 2026-08"`) |
| `ops` | 브라우저 조작 횟수(정수). 합칠 때 더해서 찍는다 |

## 근거 등급(ev)

건물과 가게 모두 이 다섯 가지 가운데 하나를 적는다. 보고할 때는 합치기 스크립트가 찍는 수를 그대로 옮긴다.

| `ev` | 뜻 | 옛 표기 |
|---|---|---|
| `photo` 사진 | 장소 사진이나 로드뷰로 직접 봤다 | `conf: "high"`, `seen: true` |
| `address` 주소 | 장소 목록에서 상호·층·호수만 확인했다. 색과 모양은 추정이다 | `seen: false` |
| `label` 표기 | 지도에 적힌 글자나 앞선 조사에서 옮겼다 | `conf: "mid"` |
| `category` 업종 | 상호를 모른다. 업종만 안다 | |
| `none` 없음 | 본 것이 없다(짐작). 가게에서는 이름 없는 칸(벽, 주차장 입구, 출입구) | `conf: "low"` |

옛 표기도 읽지만 새로 적을 때는 `ev` 만 쓴다. 가게에 등급이 없으면 `label` 로 본다.

## 건물

| 칸 | 값 |
|---|---|
| `name` | 지도에 보이는 건물 이름. 모르면 `""` |
| `levels` | 보고 센 지상 층수. 모르면 `null` |
| `facade.type` | `tile` 타일·석재 패널 · `stone` · `glass` 커튼월 · `metal` · `concrete` · `brick` · `paint` |
| `facade.windows` | `band` 가로 띠창 · `grid` 격자 · `curtain` 전면 유리 · `punched` 뚫린 창 |
| `roof` | `sign` 옥탑 간판 · `ac` 실외기 · `tank` 물탱크 · `garden` |
| `entrance.dir` | 출입구가 있는 면: `N NE E SE S SW W NW`. 거리의 기울기에 맞춰 네 방향만 쓰는 편이 쉽다 |
| `signs.density` | `low` · `mid` · `high` |
| `src` | 무엇을 어디서 보고 적었는가 |

## 가게(shops, fronts)

| 칸 | 값 |
|---|---|
| `name` | **표시 이름**. 간판에 그대로 찍힌다. 모르면 `""` 로 두고 `cat` 을 적는다(합칠 때 업종 이름이 들어간다). 메모를 여기에 적지 않는다 |
| `floor` · `unit` | 층(지하는 `-1`, 모르면 `null`) · 호수(`"103호"`, 모르면 `null`. 게임에는 들어가지 않는다) |
| `dir` · `pos` · `width` | 간판이 있는 면 · 그 면을 밖에서 볼 때 가게 가운데의 위치(왼쪽 끝 0 ~ 오른쪽 끝 1) · 면에서 차지하는 폭(0~1). 모르면 `null` |
| `cat` | `food cafe bar retail beauty medical academy bank office fitness etc` |
| `type` | 전면 유형. 프로젝트에서 정한 이름(영문 소문자, 예: `diner`, `parking`). 없어도 된다 |
| `sign` | `{ "bg": 바탕색, "fg": 글자색, "style": 형태 }`. 형태: `panel` 판 · `channel` 입체 글자 · `flex` 천막 · `awning` 어닝 · `vertical` 세로 돌출 · `window` 유리 글자 |
| `ev` | 근거 등급(위 표) |
| `src` | 본 곳과 촬영 연월(`"로드뷰 2026-08, ○○길 횡단보도에서"`) |
| `notes` · `wall` · `glass` · `front` · `night` | 조사 메모(벽, 유리, 전면, 밤 모습). 모델을 만드는 담당이 읽는다. 게임에는 들어가지 않는다 |

## 합친 결과(bldgdata.js)

- `BLDG[id]` = 건물 하나: `name levels type color accent win roof ent bands vertical dens ev conf shops`.
- `shops` 한 줄 = `[표시 이름, 층, 면, 위치, 업종, 바탕색, 글자색, 형태, 근거, 폭, 전면 유형]`. 앞의 여덟 칸은 옛 형식과 같다.
- 1층 전면의 칸 순서는 `층 = 1` 인 줄을 면별로 모아 위치 순으로 늘어놓으면 나온다.
- `BLDG_META` = 합친 시각, 건물·가게 수, 등급별 가게 수(`ev`), 조작 횟수의 합(`ops`), 조사별 정보(`surveys`).

## 규칙

- 본 것만 적는다. 확인하지 못한 칸은 `null` 이나 빈 값으로 둔다. 짐작은 `ev` 를 `none` 으로 적는다. 상호를 지어내지 않는다.
- 표시 이름과 메모를 섞지 않는다. `"상호 미확인"` 같은 글자가 `name` 에 있으면 합칠 때 업종 이름으로 바뀌고 수가 찍힌다.
- 간판 색은 대략의 색만 적는다. 로고 그림과 고유한 글자 도안은 묘사하지 않는다.
- 사진을 내려받지 않는다. 얼굴, 차 번호 같은 개인정보를 적지 않는다.
- 10분마다 파일을 덮어써 저장한다. 중간에 멈춰도 남는다. 주석 없는 올바른 JSON 이어야 한다.
