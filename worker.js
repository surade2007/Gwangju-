// =====================================================================
//  광주 귀가 안내 - 중계 서버 (Cloudflare Worker)  [1단계: API 테스트용]
//
//  ※ 이 파일에는 API 키가 없습니다. 키는 Cloudflare 대시보드의
//    Worker > Settings > Variables and Secrets 에 아래 이름으로 넣으세요.
//      KAKAO_REST_KEY   : 카카오 REST API 키
//      DATA_GO_KR_KEY   : 공공데이터포털 인증키 (Decoding 키 권장)
//
//  휴대폰 브라우저로 Worker 주소를 열면 테스트 메뉴가 나옵니다.
// =====================================================================

// ---- 기본 설정 (필요하면 여기만 고치면 됩니다) -------------------------
const CONFIG = {
  // 한국철도공사_열차운행정보 (공공데이터포털)
  KORAIL_BASE: "https://apis.data.go.kr/B551457/run/v2",
  // 광주 BIS (광주광역시 버스정보) - 접속 후보 주소 (위에서부터 시도)
  BIS_BASES: [
    "http://api.gwangju.go.kr/json",
    "https://api.gwangju.go.kr/json",
  ],
  // ?base= 로 다른 주소를 시험할 때 허용하는 서버
  BIS_ALLOWED_HOSTS: ["api.gwangju.go.kr", "apis.data.go.kr"],
  // 카카오
  KAKAO_LOCAL: "https://dapi.kakao.com/v2/local/search/keyword.json",
  KAKAO_TRANSIT: "https://dapi.kakao.com/v2/routing/publictraffic",
  // 출발/도착 이름 (카카오 장소검색으로 좌표를 찾을 때 사용)
  FROM_NAME: "광주송정역",
  TO_NAME: "화정남초등학교",
  BUS_STOP_KEYWORD: "화정남초",
};

// ---- 진입점 ----------------------------------------------------------
export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders() });
    const url = new URL(request.url);
    const p = url.searchParams;
    try {
      switch (url.pathname) {
        case "/":
          return html(menuPage(url.origin));
        case "/test/env":
          return json(testEnv(env));
        case "/test/train":
          return json(await testTrain(env, p));
        case "/test/kakao-place":
          return json(await testKakaoPlace(env, p));
        case "/test/kakao-route":
          return json(await testKakaoRoute(env, p));
        case "/test/bus-stops":
          return json(await testBusStops(env, p));
        case "/test/bus-arrive":
          return json(await testBusArrive(env, p));
        case "/test/bis-probe":
          return json(await testBisProbe(env, p));
        default:
          return json({ 오류: "없는 주소입니다. 맨 앞 주소(/)로 가서 메뉴를 확인하세요." }, 404);
      }
    } catch (e) {
      return json({ 확인결과: "❌ Worker 내부 오류", 오류내용: String(e && e.message || e) }, 500);
    }
  },
};

// ---- 테스트 0: 환경변수 확인 (키 값은 절대 보여주지 않음) -------------
function testEnv(env) {
  const k = !!env.KAKAO_REST_KEY;
  const d = !!env.DATA_GO_KR_KEY;
  return {
    확인결과: k && d ? "✅ 두 키 모두 등록됨" : "❌ 등록 안 된 키가 있습니다",
    KAKAO_REST_KEY: k ? "등록됨" : "없음",
    DATA_GO_KR_KEY: d ? "등록됨" : "없음",
    DATA_GO_KR_KEY_형태: d ? (env.DATA_GO_KR_KEY.includes("%") ? "Encoding 키 (그대로 사용)" : "Decoding 키 (자동 인코딩)") : "-",
  };
}

// ---- 테스트 1: 열차 운행정보 -----------------------------------------
//  /test/train?no=열차번호&date=YYYYMMDD&op=info|plan
async function testTrain(env, p) {
  needKey(env, "DATA_GO_KR_KEY");
  const no = (p.get("no") || "").replace(/\D/g, "");
  const op = p.get("op") === "plan" ? "travelerTrainRunPlan2" : "travelerTrainRunInfo2";
  // 운행정보(info)는 '어제까지'만 있다는 이용자 보고가 있어 기본값을 어제로 둠
  const date = p.get("date") || ymdKST(op === "travelerTrainRunInfo2" ? -1 : 0);
  const q = new URLSearchParams({ pageNo: "1", numOfRows: "100", returnType: "json" });
  q.set("cond[run_ymd::EQ]", date);
  if (no) q.set("cond[trn_no::EQ]", no.padStart(5, "0"));
  forwardExtra(p, q, ["no", "date", "op"]);
  const target = `${CONFIG.KORAIL_BASE}/${op}?serviceKey=${dataKey(env)}&${q.toString()}`;
  const r = await call(target);
  return {
    확인결과: r.ok && !looksLikeError(r.body) ? "✅ 응답 받음 (아래 내용 확인)" : "❌ 실패 또는 오류 응답",
    조회조건: { 오퍼레이션: op, 운행일: date, 열차번호: no || "(전체)" },
    HTTP상태: r.status,
    응답: r.body,
  };
}

// ---- 테스트 2: 카카오 장소검색 (좌표 찾기) ----------------------------
//  /test/kakao-place?q=검색어
async function testKakaoPlace(env, p) {
  needKey(env, "KAKAO_REST_KEY");
  const q = p.get("q") || CONFIG.FROM_NAME;
  const r = await kakaoGet(env, `${CONFIG.KAKAO_LOCAL}?query=${encodeURIComponent(q)}&size=5`);
  const docs = r.body && r.body.documents;
  return {
    확인결과: Array.isArray(docs) ? `✅ ${docs.length}건 찾음` : "❌ 실패 (아래 응답 확인)",
    검색어: q,
    HTTP상태: r.status,
    요약: Array.isArray(docs) ? docs.map(d => ({ 이름: d.place_name, 주소: d.road_address_name || d.address_name, x경도: d.x, y위도: d.y })) : undefined,
    응답: Array.isArray(docs) ? undefined : r.body,
  };
}

// ---- 테스트 3: 카카오 대중교통 경로 -----------------------------------
//  /test/kakao-route              (광주송정역 → 화정남초등학교, 좌표 자동검색)
//  /test/kakao-route?sx=&sy=&ex=&ey=  (좌표 직접 지정)
async function testKakaoRoute(env, p) {
  needKey(env, "KAKAO_REST_KEY");
  let sx = p.get("sx"), sy = p.get("sy"), ex = p.get("ex"), ey = p.get("ey");
  const found = {};
  if (!sx || !sy) { const s = await kakaoFirstPlace(env, CONFIG.FROM_NAME); found.출발 = s; sx = s && s.x; sy = s && s.y; }
  if (!ex || !ey) { const t = await kakaoFirstPlace(env, CONFIG.TO_NAME); found.도착 = t; ex = t && t.x; ey = t && t.y; }
  if (!sx || !ex) return { 확인결과: "❌ 출발/도착 좌표를 못 찾음 (먼저 kakao-place 테스트 확인)", found };
  const q = new URLSearchParams({ start_x: sx, start_y: sy, end_x: ex, end_y: ey });
  forwardExtra(p, q, ["sx", "sy", "ex", "ey"]);
  const r = await kakaoGet(env, `${CONFIG.KAKAO_TRANSIT}?${q.toString()}`);
  return {
    확인결과: r.ok && !looksLikeError(r.body) ? "✅ 경로 응답 받음" : "❌ 실패 (아래 응답 확인)",
    출발: found.출발 ? found.출발.place_name : `${sx},${sy}`,
    도착: found.도착 ? found.도착.place_name : `${ex},${ey}`,
    HTTP상태: r.status,
    응답: r.body,
  };
}

// ---- 테스트 4: 광주 BIS 정류장 찾기 -----------------------------------
//  /test/bus-stops?q=화정남초
async function testBusStops(env, p) {
  needKey(env, "DATA_GO_KR_KEY");
  const q = p.get("q") || CONFIG.BUS_STOP_KEYWORD;
  const r = await bisCall(env, "stationInfo", {}, bisBases(p), 25000);
  const rows = findRows(r.body).filter(o => Object.values(o).some(v => typeof v === "string" && v.includes(q)));
  return {
    확인결과: rows.length ? `✅ '${q}' 정류장 ${rows.length}곳 찾음 → BUSSTOP_ID를 메모하세요` : "❌ 못 찾음 (아래 응답 확인)",
    사용한_주소: r.base,
    사용한_키이름: r.keyName,
    HTTP상태: r.status,
    찾은정류장: rows,
    응답_앞부분: rows.length ? undefined : preview(r.body),
  };
}

// ---- 테스트 5: 광주 BIS 도착정보 --------------------------------------
//  /test/bus-arrive?id=BUSSTOP_ID
async function testBusArrive(env, p) {
  needKey(env, "DATA_GO_KR_KEY");
  const id = p.get("id");
  if (!id) return { 확인결과: "❌ 주소 끝에 ?id=정류장번호 를 붙여주세요 (bus-stops 테스트에서 확인)" };
  const r = await bisCall(env, "arriveInfo", { BUSSTOP_ID: id }, bisBases(p));
  return {
    확인결과: r.ok && !looksLikeError(r.body) ? "✅ 도착정보 응답 받음" : "❌ 실패 (아래 응답 확인)",
    정류장ID: id,
    사용한_키이름: r.keyName,
    HTTP상태: r.status,
    응답: r.body,
  };
}

// ---- 테스트 6: 광주 BIS 접속 진단 -----------------------------------
//  /test/bis-probe            (후보 주소마다 가벼운 요청을 보내 결과 비교)
//  /test/bis-probe?base=주소   (공공데이터포털에 적힌 주소를 직접 시험)
async function testBisProbe(env, p) {
  needKey(env, "DATA_GO_KR_KEY");
  const results = [];
  for (const base of bisBases(p)) {
    for (const keyName of ["ServiceKey", "serviceKey"]) {
      const t0 = Date.now();
      const r = await call(`${base}/arriveInfo?${keyName}=${dataKey(env)}&BUSSTOP_ID=1`, {}, 8000);
      results.push({
        주소: base, 키이름: keyName, HTTP상태: r.status, 걸린시간_ms: Date.now() - t0,
        응답_앞부분: preview(r.body).slice(0, 300),
      });
    }
  }
  const ok = results.some(x => x.HTTP상태 === 200);
  return {
    확인결과: ok ? "✅ 연결되는 주소가 있음 (HTTP상태 200인 줄 확인)" : "❌ 모든 주소 연결 실패",
    결과: results,
  };
}

// ---- 공통 도우미 -----------------------------------------------------
function needKey(env, name) {
  if (!env[name]) throw new Error(`${name} 환경변수가 없습니다. Cloudflare 대시보드에서 등록하세요.`);
}

// 공공데이터 키: Encoding 키(%포함)는 그대로, Decoding 키는 인코딩
function dataKey(env) {
  const k = env.DATA_GO_KR_KEY.trim();
  return k.includes("%") ? k : encodeURIComponent(k);
}

// ?base= 가 있으면 그 주소만(허용된 서버일 때), 없으면 기본 후보 주소들
function bisBases(p) {
  const b = p && p.get("base");
  if (!b) return CONFIG.BIS_BASES;
  let u;
  try { u = new URL(b); } catch { throw new Error("base 주소 형식이 잘못됐습니다."); }
  if (!CONFIG.BIS_ALLOWED_HOSTS.includes(u.hostname)) throw new Error("허용되지 않은 서버입니다: " + u.hostname);
  return [b.replace(/\/+$/, "")];
}

// 광주 BIS: 주소 후보 x 키 이름(ServiceKey / serviceKey)을 차례로 시도
async function bisCall(env, op, params, bases = CONFIG.BIS_BASES, timeoutMs = 10000) {
  const qs = new URLSearchParams(params).toString();
  let last;
  for (const base of bases) {
    for (const keyName of ["ServiceKey", "serviceKey"]) {
      const target = `${base}/${op}?${keyName}=${dataKey(env)}${qs ? "&" + qs : ""}`;
      last = await call(target, {}, timeoutMs);
      last.keyName = keyName;
      last.base = base;
      if (last.ok && !looksLikeError(last.body)) return last;
      if (last.status === 0) break; // 연결 자체가 안 되면 다음 주소로
    }
  }
  return last;
}

async function kakaoFirstPlace(env, q) {
  const r = await kakaoGet(env, `${CONFIG.KAKAO_LOCAL}?query=${encodeURIComponent(q)}&size=1`);
  return r.body && r.body.documents && r.body.documents[0];
}

function kakaoGet(env, target) {
  return call(target, { headers: { Authorization: `KakaoAK ${env.KAKAO_REST_KEY.trim()}` } });
}

async function call(target, init = {}, timeoutMs = 10000) {
  try {
    const res = await fetch(target, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = text.length > 3000 ? text.slice(0, 3000) + " …(생략)" : text; }
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: "연결 실패: " + String(e) };
  }
}

// 응답 속 오류 표시(공공데이터 공통 오류 등) 감지
function looksLikeError(body) {
  const s = typeof body === "string" ? body : JSON.stringify(body);
  return /SERVICE_KEY|SERVICE KEY|NOT_REGISTERED|LIMITED_NUMBER|errorType|"msg"|OpenAPI_ServiceResponse|<errMsg>|Unauthorized/i.test(s.slice(0, 2000));
}

// JSON 안에서 객체 배열(목록)을 모두 찾아 하나로 합침
function findRows(body) {
  const out = [];
  (function walk(v) {
    if (Array.isArray(v)) v.forEach(x => (x && typeof x === "object" && !Array.isArray(x) ? out.push(x) : walk(x)));
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  })(body);
  return out;
}

function preview(body) {
  const s = typeof body === "string" ? body : JSON.stringify(body);
  return s.slice(0, 1500);
}

// 알려진 이름 외의 주소 파라미터는 그대로 전달 (파라미터 이름 실험용)
function forwardExtra(src, dst, known) {
  for (const [k, v] of src) if (!known.includes(k)) dst.set(k, v);
}

// 한국시간 기준 날짜 YYYYMMDD (offsetDays: -1이면 어제)
function ymdKST(offsetDays = 0) {
  const d = new Date(Date.now() + 9 * 3600e3 + offsetDays * 86400e3);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders() },
  });
}

function html(body) {
  return new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

function menuPage(origin) {
  const links = [
    ["/test/env", "0. 키 등록 확인"],
    ["/test/kakao-place?q=광주송정역", "1. 카카오 장소검색 (광주송정역)"],
    ["/test/kakao-place?q=화정남초등학교", "2. 카카오 장소검색 (화정남초)"],
    ["/test/kakao-route", "3. 카카오 대중교통 경로 (송정역→화정남초)"],
    ["/test/bus-stops?q=화정남초", "4. 광주버스 정류장 찾기 (화정남초)"],
    ["/test/bis-probe", "4-1. 광주버스 접속 진단"],
    ["/test/bus-arrive?id=여기에정류장번호", "5. 광주버스 도착정보 (주소 끝 번호 바꾸기)"],
    ["/test/train", "6. 열차 운행정보 (어제, 전체)"],
    ["/test/train?op=plan", "7. 열차 운행계획 (오늘, 전체)"],
  ];
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>귀가안내 Worker 테스트</title>
<style>body{font-family:sans-serif;padding:16px;line-height:1.5}a{display:block;padding:14px;margin:8px 0;
background:#f1f5f9;border-radius:10px;text-decoration:none;color:#0f172a;font-size:17px}</style></head>
<body><h2>🚆 귀가안내 Worker 테스트</h2><p>하나씩 눌러서 ✅ 가 나오는지 확인하세요.</p>
${links.map(([h, t]) => `<a href="${origin}${h}">${t}</a>`).join("")}
</body></html>`;
}
