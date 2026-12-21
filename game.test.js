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
