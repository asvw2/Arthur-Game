const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

function loadGame() {
  const context2d = new Proxy({}, {
    get(target, key) {
      if (key === 'getImageData') return () => ({ data: [] });
      return target[key] || (() => {});
    }
  });
  const elements = new Map();
  const element = () => ({
    style: {}, classList: { add() {}, remove() {} },
    addEventListener() {}, getContext: () => context2d
  });
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element,
    querySelectorAll: () => []
  };
  const context = vm.createContext({
    document, window: { innerWidth: 800, innerHeight: 600, addEventListener() {} },
    performance: { now: () => 0 }, requestAnimationFrame() {},
    setTimeout() {}, clearTimeout() {}, console
  });
  const html = readFileSync('index.html', 'utf8');
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  return code => vm.runInContext(code, context);
}

test('off-road recovery retains progress and does not slow the player excessively', () => {
  const run = loadGame();
  const result = run(`(() => {
    resetRace();
    karts = [karts[0]];
    const player = karts[0];
    player.x = 1700; player.y = 1280; player.nextWp = 1;
    update(1 / 60);
    const progress = player.progress;
    player.x = 1500; player.y = 1500; player.speed = 390;
    keys.ArrowUp = true;
    update(1 / 60);
    return { progress, after: player.progress, speed: player.speed };
  })()`);
  assert.equal(result.after, result.progress);
  assert.ok(result.speed > 380);
});

test('the drag race has many boxes and ends only at its finish line', () => {
  const run = loadGame();
  const result = run(`(() => {
    track = TRACKS.drag;
    resetRace();
    karts = [karts[0]];
    const player = karts[0];
    player.x = 650; player.y = 735;
    update(1 / 60);
    const collected = !!player.item && !itemBoxes[0].active;
    player.nextWp = track.waypoints.length - 1;
    player.x = 2090; player.y = 800;
    update(1 / 60);
    const before = player.finished;
    player.x = 2101; player.y = 1000;
    update(1 / 60);
    const outside = player.finished;
    player.x = 2101; player.y = 800;
    update(1 / 60);
    return { boxes: itemBoxes.length, collected, laps: track.laps, before, outside,
      finished: player.finished, state: raceState, display: lapEl.textContent };
  })()`);
  assert.equal(result.boxes, 18);
  assert.equal(result.collected, true);
  assert.equal(result.laps, 1);
  assert.equal(result.before, false);
  assert.equal(result.outside, false);
  assert.equal(result.finished, true);
  assert.equal(result.state, 'finished');
  assert.equal(result.display, 'LAP: 1/1');
});

test('finished racers rank by finish time and circuit races still take three laps', () => {
  const run = loadGame();
  const result = run(`(() => {
    resetRace();
    const player = karts[0], rival = karts[1];
    rival.finished = true; rival.finishTime = 10; rival.progress = 0;
    player.progress = 100;
    const leader = rankKarts()[0].name;
    karts = [player];
    player.nextWp = 0; player.x = 1200; player.y = 1280;
    update(1 / 60);
    return { leader, lap: player.lap, finished: player.finished, display: lapEl.textContent };
  })()`);
  assert.equal(result.leader, 'JADE');
  assert.equal(result.lap, 2);
  assert.equal(result.finished, false);
  assert.equal(result.display, 'LAP: 2/3');
});

test('freehand loops create a raceable course and reject incomplete or tiny drawings', () => {
  const run = loadGame();
  const result = run(`(() => {
    const points = [
      {x: 400, y: 400}, {x: 1800, y: 400},
      {x: 1800, y: 1200}, {x: 400, y: 1200}, {x: 400, y: 400}
    ];
    const custom = courseFromDrawing(points);
    track = custom;
    resetRace();
    const startsOnRoad = karts.every(k => isOnTrack(k.x, k.y));
    const player = karts[0];
    player.x = custom.waypoints[1].x; player.y = custom.waypoints[1].y;
    update(1 / 60);
    const advanced = player.nextWp === 2;
    let incomplete = false, tiny = false;
    try { courseFromDrawing(points.slice(0, -1)); } catch (e) { incomplete = e instanceof CourseDrawingError; }
    try { courseFromDrawing([{x: 400, y: 400}, {x: 500, y: 400}, {x: 500, y: 500}, {x: 400, y: 400}]); }
    catch (e) { tiny = e instanceof CourseDrawingError; }
    return { startsOnRoad, advanced, incomplete, tiny, count: custom.waypoints.length,
      ramps: custom.ramps.length, angle: custom.start.angle };
  })()`);
  assert.equal(result.startsOnRoad, true);
  assert.equal(result.advanced, true);
  assert.equal(result.incomplete, true);
  assert.equal(result.tiny, true);
  assert.ok(result.count > 4);
  assert.equal(result.ramps, 0);
  assert.ok(Math.abs(result.angle + Math.PI / 2) < 0.01);
});

test('Circuit Park generates four separated on-road ramps away from pickups', () => {
  const run = loadGame();
  const result = run(`(() => {
    for (let i = 0; i < 1000; i++) {
      const ramps = makeCircuitRamps();
      if (ramps.length !== 4 || ramps.some((r, index) =>
        !isOnTrack(r.x, r.y) ||
        [track.start, ...track.boostPads, ...track.itemBoxes].some(p => Math.hypot(r.x-p.x, r.y-p.y) <= 160) ||
        ramps.slice(0, index).some(p => Math.hypot(r.x-p.x, r.y-p.y) <= 180))) return false;
    }
    return true;
  })()`);
  assert.equal(result, true);
});

test('ramps launch moving karts once per contact and they land again', () => {
  const run = loadGame();
  const result = run(`(() => {
    resetRace();
    karts = [karts[0]];
    const player = karts[0], ramp = track.ramps[0];
    player.x = ramp.x; player.y = ramp.y; player.speed = 200;
    update(1 / 60);
    const launched = player.jumpTimer > 0;
    update(1 / 60);
    const airborne = player.jumpHeight > 0;
    player.speed = 0;
    for (let i = 0; i < 90; i++) update(1 / 60);
    return { launched, airborne, landed: player.jumpTimer === 0 && player.jumpHeight === 0 };
  })()`);
  assert.equal(result.launched, true);
  assert.equal(result.airborne, true);
  assert.equal(result.landed, true);
});
