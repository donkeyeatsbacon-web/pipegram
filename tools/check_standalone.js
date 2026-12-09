// Run the standalone build's own code headlessly and put it through the checks
// the engine build runs: the rule, the clues, the route, the pointer, the three
// flow endings, and the geometry in both orientations. Then plant faults it
// must catch, so a clean run means something.
//
//   node tools/check_standalone.js [build/pipegram.html]

const fs = require("fs");
const vm = require("vm");
const path = require("path");

const file = process.argv[2] || path.join(__dirname, "..", "build", "pipegram.html");
const html = fs.readFileSync(file, "utf8");
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error("no <script> in " + file); process.exit(1); }
const source = m[1];

// ---- the smallest browser that will do ----------------------------------
function makeCtx() {
  const noop = () => {};
  const ctx = {
    font: "16px sans",
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "", lineJoin: "",
    setTransform: noop, fillRect: noop, strokeRect: noop, beginPath: noop,
    moveTo: noop, lineTo: noop, closePath: noop, stroke: noop, fill: noop,
    arc: noop, fillText: noop, save: noop, restore: noop, clearRect: noop,
    measureText(t) {
      const px = parseFloat((this.font.match(/(\d+(?:\.\d+)?)px/) || [0, 16])[1]);
      return { width: String(t).length * px * 0.55 };
    },
  };
  return ctx;
}
const canvas = {
  width: 0, height: 0, style: {},
  getContext: () => CTX,
  addEventListener: () => {},
  setPointerCapture: () => {},
  releasePointerCapture: () => {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: win.innerWidth, height: win.innerHeight }),
};
const CTX = makeCtx();
const win = {
  innerWidth: 760, innerHeight: 1080, devicePixelRatio: 1,
  addEventListener: () => {},
};

const sandbox = {
  window: win,
  document: { getElementById: () => canvas },
  requestAnimationFrame: () => 0,
  setTimeout: () => 0,
  console,
  Math, JSON, Set, Map, Array, Number, String, Object, parseInt, parseFloat, isNaN,
};
sandbox.globalThis = sandbox;
sandbox.devicePixelRatio = 1;

// The game's own code uses `const` at the top level, so its bindings are
// script-scoped and unreachable from outside. Appending the checks to the same
// source is what lets them see the real functions rather than copies.
const driver = `
// =======================================================================
globalThis.__T = {
  get: n => eval(n),
  set: (n, v) => eval(n + " = v"),
  call: (n, ...a) => eval(n)(...a),
};
`;

vm.createContext(sandbox);
vm.runInContext(source + driver, sandbox, { filename: "pipegram.html" });
const T = sandbox.__T;
const G = n => T.get(n);
const S = (n, v) => T.set(n, v);
const C = (n, ...a) => T.call(n, ...a);

// ---- checks --------------------------------------------------------------
const PIPE = 1, UNKNOWN = 0, MODE_ZEN = 0, MODE_FLOW = 1;
const puzzles = G("puzzles");
let fails = 0;
const lines = [];

function fmt(c) { return "(" + c[0] + ", " + c[1] + ")"; }
function markAt(c) { return C("markAt", c); }
function key(c) { return c[0] + "," + c[1]; }

function runsOf(bits) {
  const out = []; let n = 0;
  for (const b of bits) { if (b) n++; else if (n) { out.push(n); n = 0; } }
  if (n) out.push(n);
  return out;
}

function laySolution() {
  for (const k of G("solution").keys()) C("setFill", k.split(",").map(Number), PIPE);
  C("afterChange");
}

function ruleCheck(errs) {
  const sol = G("solution"), walk = G("sol_walk");
  const inlet = G("inlet"), outlet = G("outlet");
  if (walk.length !== sol.size) errs.push("the walk visits " + walk.length + " of " + sol.size + " pipe cells");
  const seen = new Set(walk.map(key));
  if (seen.size !== walk.length) errs.push("the walk repeats a cell -- that is not a simple path");
  for (const k of sol.keys()) if (!seen.has(k)) errs.push("pipe cell " + k + " is not on the walk");
  for (const [k, mask] of sol) {
    const c = k.split(",").map(Number);
    const want = (key(c) === key(inlet) || key(c) === key(outlet)) ? 1 : 2;
    let n = 0; for (let b = 0; b < 4; b++) if (mask & (1 << b)) n++;
    if (n !== want) errs.push("pipe cell " + k + " has " + n + " joints, wants " + want);
  }
  if (key(walk[0]) !== key(inlet)) errs.push("the walk does not start at the inlet");
  if (key(walk[walk.length - 1]) !== key(outlet)) errs.push("the walk does not reach the outlet");
}

function clueCheck(errs, p) {
  const W = G("W"), H = G("H");
  for (let y = 0; y < H; y++) {
    const bits = [];
    for (let x = 0; x < W; x++) bits.push(p.solution[y][x] === "1" ? 1 : 0);
    if (runsOf(bits).join(",") !== p.row_clues[y].join(",")) errs.push("row " + y + " clue does not match the answer");
  }
  for (let x = 0; x < W; x++) {
    const bits = [];
    for (let y = 0; y < H; y++) bits.push(p.solution[y][x] === "1" ? 1 : 0);
    if (runsOf(bits).join(",") !== p.col_clues[x].join(",")) errs.push("col " + x + " clue does not match the answer");
  }
}

function solveCheck(errs, i) {
  C("loadPuzzle", i);
  S("mode", MODE_ZEN);
  laySolution();
  if (!G("solved")) errs.push("laying the whole answer did not solve it");
  if (!C("routeComplete")) errs.push("the answer laid does not make a complete route");
  if (G("route").length !== G("sol_walk").length) errs.push("the traced route is not the answer's walk");
}

/** The pointer glitch: a press that wins must still let go, and the move after
 *  it must lay nothing. Everything else here lays cells straight through
 *  setFill, which is exactly how this went unseen in the engine build. */
function inputCheck(errs, i) {
  C("loadPuzzle", i);
  S("mode", MODE_ZEN);
  const walk = G("sol_walk");
  if (walk.length < 3 || G("cell") <= 0) return;

  const final = walk[walk.length - 2];
  for (let k = 1; k < walk.length - 2; k++) C("setFill", walk[k], PIPE);
  C("afterChange");
  C("draw");
  S("buttons", []);          // nothing is on screen to press in this harness
  if (G("solved")) { errs.push("solved before the last cell was laid"); return; }

  C("pointerPressed", C("cellCentre", final), 0);
  if (markAt(final) !== PIPE) errs.push("pressing " + fmt(final) + " laid nothing");
  if (!G("solved")) errs.push("laying the last cell through the pointer did not solve it");

  C("pointerReleased");
  if (G("dragging")) errs.push("the drag never let go after the win");

  // the symptom: with the drag stuck, moving over a cell painted it
  const W = G("W"), H = G("H"), sol = G("solution");
  let blank = null;
  for (let y = 0; y < H && !blank; y++)
    for (let x = 0; x < W && !blank; x++)
      if (!sol.has(x + "," + y) && markAt([x, y]) === UNKNOWN) blank = [x, y];
  if (blank) {
    C("pointerMoved", C("cellCentre", blank));
    if (markAt(blank) !== UNKNOWN) errs.push("moving the mouse after the win laid pipe at " + fmt(blank));
    if (!G("solved")) errs.push("moving the mouse after the win undid the win");
  }
}

function step(seconds, dt) {
  for (let t = 0; t < seconds; t += dt) {
    C("flowStep", dt);
    if (G("lost") || G("solved")) return;
  }
}

/** Flow's three endings: the water gets home, the water catches up and the
 *  pressure bursts a joint, the water is routed into pipe the route never
 *  used and escapes there. Plus the Zen door only opening one way. */
function flowCheck(errs, i) {
  // 1. the whole route laid -- the water should get home
  C("loadPuzzle", i);
  S("mode", MODE_FLOW);
  S("grace_left", 0.0);
  S("flowing", true);
  laySolution();
  step(400.0, 0.25);
  if (!G("solved")) errs.push("the water did not get home down the finished route");
  if (G("lost")) errs.push("the finished route burst anyway");

  // 2. nothing laid -- the water catches up and the pressure tells
  C("loadPuzzle", i);
  S("mode", MODE_FLOW);
  S("grace_left", 0.0);
  S("flowing", true);
  step(60.0, 0.25);
  if (!G("lost")) errs.push("an empty board never burst");
  else if (G("burst_leak")) errs.push("an empty board burst as a leak, not as pressure");

  // 3. pipe hanging off the route -- the water escapes at that junction
  C("loadPuzzle", i);
  S("mode", MODE_FLOW);
  const walk = G("sol_walk");
  if (walk.length >= 6) {
    for (let k = 1; k < walk.length - 3; k++) C("setFill", walk[k], PIPE);
    C("afterChange");
    const onRoute = new Set(G("route").map(key));
    const inlet = key(G("inlet")), outlet = key(G("outlet"));
    const W = G("W"), H = G("H"), sol = G("solution");
    let spare = null;
    for (let y = 0; y < H && !spare; y++) {
      for (let x = 0; x < W && !spare; x++) {
        const c = [x, y];
        if (sol.has(key(c)) || markAt(c) === PIPE) continue;
        let touch = 0, bad = false;
        for (const d of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          const n = [x + d[0], y + d[1]];
          if (markAt(n) !== PIPE) continue;
          touch++;
          if (!onRoute.has(key(n)) || key(n) === inlet || key(n) === outlet) bad = true;
        }
        if (touch === 1 && !bad) spare = c;
      }
    }
    if (spare) {
      C("setFill", spare, PIPE);
      C("afterChange");
      if (G("route_fault") < 0) errs.push("pipe hung off the route at " + fmt(spare) + " was not seen as a fault");
      S("grace_left", 0.0);
      S("flowing", true);
      step(120.0, 0.25);
      if (!G("lost")) errs.push("the water never burst at the junction at " + fmt(spare));
      else if (!G("burst_leak")) errs.push("the junction burst as pressure, not as a leak");
    }
  }

  // 4. the Zen door opens one way only
  C("loadPuzzle", i);
  S("mode", MODE_FLOW);
  C("doAction", "mode");
  if (G("mode") !== MODE_ZEN || !G("zen_locked")) errs.push("Flow did not drop to Zen");
  C("doAction", "mode");
  if (G("mode") !== MODE_ZEN) errs.push("a locked Zen puzzle went back to Flow");
}

// ---- geometry ------------------------------------------------------------
function inside(o, r) {
  return r[0] >= o[0] - 0.5 && r[1] >= o[1] - 0.5
      && r[0] + r[2] <= o[0] + o[2] + 0.5 && r[1] + r[3] <= o[1] + o[3] + 0.5;
}
function hits(a, b) {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}
function geomCheck(errs) {
  const VW = G("VW"), VH = G("VH"), cell = G("cell"), W = G("W"), H = G("H");
  const origin = G("origin"), gl = G("gutter_l"), gt = G("gutter_t");
  const head_h = G("head_h"), ctrl_h = G("ctrl_h");
  const view = [0, 0, VW, VH];
  const board = [origin[0] - gl, origin[1] - gt, cell * W + gl, cell * H + gt];
  const grid = [origin[0], origin[1], cell * W, cell * H];

  if (!inside(view, board)) errs.push("board runs off the " + VW + "x" + VH + " viewport");
  if (cell < 30.0) errs.push("cells are " + cell.toFixed(1) + "px -- too small to hit with a thumb");
  if (ctrl_h > 0 && hits(grid, [0, VH - ctrl_h, VW, ctrl_h]))
    errs.push("grid reaches y=" + (grid[1] + grid[3]).toFixed(0) + ", into the controls");
  if (head_h > 0 && hits(grid, [0, 0, VW, head_h]))
    errs.push("grid starts at y=" + grid[1].toFixed(0) + ", inside the header");
  if (!inside(view, C("bannerRect"))) errs.push("banner runs off the viewport");

  const bs = G("buttons");
  for (const b of bs) {
    const r = b.rect;
    if (!inside(view, r)) errs.push("'" + b.action + "' runs off the viewport");
    if (r[2] < 34.0 || r[3] < 28.0)
      errs.push("'" + b.action + "' is only " + r[2].toFixed(0) + "x" + r[3].toFixed(0) + " -- too small to hit");
    if (hits(board, r)) errs.push("'" + b.action + "' overlaps the board");
  }
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++)
      if (hits(bs[i].rect, bs[j].rect))
        errs.push("'" + bs[i].action + "' and '" + bs[j].action + "' overlap each other");
  return bs.length;
}

function orient(land) {
  win.innerWidth = land ? 1280 : 820;
  win.innerHeight = land ? 820 : 1280;
  C("applyLayout");
}

// ---- run -----------------------------------------------------------------
function report(tag, errs) {
  if (!errs.length) { lines.push("  " + tag.padEnd(30) + "ok"); return; }
  fails += errs.length;
  for (const e of errs) lines.push("  " + tag.padEnd(30) + "FAULT  " + e);
}

console.log("standalone build: " + path.resolve(file));
console.log("\nlogic, over " + puzzles.length + " puzzles");
orient(false);
for (let i = 0; i < puzzles.length; i++) {
  const errs = [];
  C("loadPuzzle", i);
  const tag = (puzzles[i].name || String(i)) + " " + G("W") + "x" + G("H");
  ruleCheck(errs);
  clueCheck(errs, puzzles[i]);
  solveCheck(errs, i);
  inputCheck(errs, i);
  flowCheck(errs, i);
  report(tag, errs);
}

console.log(lines.join("\n"));
lines.length = 0;
console.log("\ngeometry, both ways up");
for (const land of [false, true]) {
  console.log("  --- " + (land ? "landscape" : "portrait") + " ---");
  orient(land);
  for (let i = 0; i < puzzles.length; i++) {
    C("loadPuzzle", i);
    C("applyLayout");
    C("draw");
    const errs = [];
    const n = geomCheck(errs);
    report((puzzles[i].name || String(i)) + " " + G("W") + "x" + G("H")
      + " [" + n + " btn, " + G("cell").toFixed(0) + "px]", errs);
  }
  console.log(lines.join("\n"));
  lines.length = 0;
}

// ---- the checks must be able to fail ------------------------------------
console.log("\nplanted faults (each must be caught)");
let caught = 0, planted = 0;

function plant(name, breakIt, restore, run) {
  planted++;
  breakIt();
  const errs = [];
  run(errs);
  restore();
  if (errs.length) { caught++; console.log("  caught: " + name + "  -- " + errs[0]); }
  else { console.log("  MISSED: " + name); }
}

orient(false);
const realRelease = G("pointerReleased");
plant("the release that wins a puzzle does not let go",
  () => S("pointerReleased", () => {}),
  () => S("pointerReleased", realRelease),
  errs => inputCheck(errs, 0));

// Both halves at once, which is what the user actually saw: the release does
// not let go AND motion paints a finished board. Either one alone is harmless,
// so the check has to be able to catch the pair.
const realMoved = G("pointerMoved");
plant("the mouse lays pipe on a solved board",
  () => {
    S("pointerReleased", () => {});
    S("pointerMoved", pos => {
      S("mouse", pos);
      const c = C("cellFromPoint", pos);
      if (G("dragging") && C("inGrid", c) && !G("painted").has(c[0] + "," + c[1])) {
        G("painted").add(c[0] + "," + c[1]);
        C("setFill", c, G("drag_fill"));
        C("afterChange");
      }
    });
  },
  () => { S("pointerReleased", realRelease); S("pointerMoved", realMoved); },
  errs => {
    const own = [];
    inputCheck(own, 0);
    const hit = own.filter(e => e.startsWith("moving the mouse after the win laid pipe"));
    if (hit.length) errs.push(hit[0]);
    else if (own.length) errs.push("wrong symptom: " + own[0]);
  });

plant("the header is tall enough to sit on the grid",
  () => { C("loadPuzzle", 0); C("applyLayout"); C("draw"); S("head_h", G("origin")[1] + 10); },
  () => { S("head_h", 124.0); C("applyLayout"); },
  errs => geomCheck(errs));

console.log("\n" + "-".repeat(58));
console.log(fails === 0 ? "logic and geometry: no faults"
                        : fails + " FAULT(S) in logic or geometry");
console.log("planted faults caught: " + caught + "/" + planted);
process.exit(fails === 0 && caught === planted ? 0 : 1);
