(() => {
  const stage = document.querySelector('.stage');
  const canvas = stage.querySelector('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;

  const WIDTH = 780;
  const HEIGHT = 385;
  const CENTER = WIDTH / 2;
  const RING_Y = 203;
  const RING_X = 330;
  const RING_DEPTH = 51;
  const BAND_WIDTH = 25;
  const BAND_DEPTH = 13;
  const PLANES = [
    { label: '.pole-measured', y: 55, radius: 185, depth: 23, fill: ['#13332d', '#245b4b', '#102d29'], edge: '#61dcb6' },
    { label: '.pole-theory', y: 294, radius: 276, depth: 62, fill: ['#142b44', '#254d6d', '#142d49'], edge: '#6eb6ff' },
  ];
  const TRACK_COUNT = 88;
  const TOOL_ANGLE = 2 * Math.PI / 3;
  const PERIOD = 5000;
  const TURN_TIME = 900;
  const TWO_PI = Math.PI * 2;
  const cards = [...document.querySelectorAll('.tool-card')];
  const nodes = [...stage.querySelectorAll('.orbit-node')];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const measuredCanvas = document.createElement('canvas');
  const theoryCanvas = document.createElement('canvas');
  const ringCanvas = document.createElement('canvas');
  const ringHaloCanvas = document.createElement('canvas');
  const tracksCanvas = document.createElement('canvas');
  const grain = createGrainTile();

  let active = Math.max(0, nodes.findIndex(node => node.getAttribute('aria-pressed') === 'true'));
  let rotation = active * TOOL_ANGLE;
  let turn = null;
  let nextTurnAt = PERIOD - TURN_TIME;
  let time = 0;
  let previousFrame = null;
  let animationFrame = 0;
  let nodeRadius = 0;
  let stageHeight = HEIGHT;
  let ringY = RING_Y;
  let ringPath;
  let tracks;

  function createTracks(top, bottom) {
    return Array.from({ length: TRACK_COUNT }, (_, index) => {
      const angle = (index + .21) * TWO_PI / TRACK_COUNT;
      const horizontal = Math.cos(angle);
      const depth = Math.sin(angle);
      return {
        topX: CENTER + top.radius * horizontal,
        topY: top.y + top.depth * depth,
        bottomX: CENTER + bottom.radius * horizontal,
        bottomY: bottom.y + bottom.depth * depth,
        front: depth > 0,
        phase: ((index * 37) % TRACK_COUNT) / TRACK_COUNT,
        period: 5.1 + (index % 7) * .27,
      };
    });
  }

  function ellipse(ctx, x, y, rx, ry, fill, stroke, width = 1) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, TWO_PI);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
  }

  function gradient(ctx, x0, y0, x1, y1, stops) {
    const paint = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([offset, color]) => paint.addColorStop(offset, color));
    return paint;
  }

  function line(ctx, x1, y1, x2, y2, paint, width = 1) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = paint;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function createGrainTile() {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 192;
    const ctx = tile.getContext('2d');
    const pixels = ctx.createImageData(tile.width, tile.height);
    let seed = 0x43d2143b;
    const sample = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let i = 0; i < pixels.data.length; i += 4) {
      const noise = sample() - sample();
      const shade = noise > 0 ? 255 : 0;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
      pixels.data[i + 3] = Math.round(Math.abs(noise) * 48);
    }
    ctx.putImageData(pixels, 0, 0);
    return tile;
  }

  function addGrain(ctx) {
    ctx.save();
    ctx.resetTransform();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = ctx.createPattern(grain, 'repeat');
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }

  function drawPlane(ctx, { y, radius, depth, fill, edge }) {
    const [start, middle, end] = fill;
    const paint = gradient(ctx, CENTER - radius, y - depth, CENTER + radius, y + depth,
      [[0, start], [.55, middle], [1, end]]);
    ellipse(ctx, CENTER, y, radius, depth, paint, edge, .8);
  }

  function drawTracks(ctx, top, bottom) {
    const far = gradient(ctx, 0, top, 0, bottom, [[0, '#93efcf1b'], [.53, '#8edddd08'], [1, '#97cbff19']]);
    const near = gradient(ctx, 0, top, 0, bottom, [[0, '#9cf9dd23'], [.51, '#97e8e913'], [1, '#99d3ff29']]);

    for (const track of tracks) {
      line(ctx, track.topX, track.topY, track.bottomX, track.bottomY, track.front ? near : far, .85);
    }
  }

  function drawOrbitSurface(ctx) {
    ringPath = new Path2D();
    ringPath.ellipse(CENTER, ringY, RING_X + BAND_WIDTH, RING_DEPTH + BAND_DEPTH, 0, 0, TWO_PI);
    ringPath.moveTo(CENTER + RING_X - BAND_WIDTH, ringY);
    ringPath.ellipse(CENTER, ringY, RING_X - BAND_WIDTH, RING_DEPTH - BAND_DEPTH, 0, 0, TWO_PI);

    ctx.fillStyle = gradient(ctx, CENTER - RING_X, ringY + RING_DEPTH, CENTER + RING_X, ringY - RING_DEPTH,
      [[0, '#318e77'], [.36, '#205f5e'], [.65, '#1a435c'], [1, '#2b548b']]);
    ctx.fill(ringPath, 'evenodd');
    ctx.fillStyle = gradient(ctx, 0, ringY - RING_DEPTH, 0, ringY + RING_DEPTH,
      [[0, '#020f1b66'], [.48, '#07172218'], [1, '#92dfe62e']]);
    ctx.fill(ringPath, 'evenodd');
  }

  function drawOrbitHalo(ctx, scale) {
    ctx.save();
    ctx.resetTransform();
    ctx.filter = `blur(${8 * scale}px)`;
    ctx.globalAlpha = .32;
    ctx.drawImage(ringCanvas, 0, 0);
    ctx.filter = `blur(${2.5 * scale}px)`;
    ctx.globalAlpha = .36;
    ctx.drawImage(ringCanvas, 0, 0);
    ctx.restore();

    // Keep the light around the ring so the surface keeps its own opacity.
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fill(ringPath, 'evenodd');
    ctx.restore();
  }

  function drawSphereShadows(spheres) {
    context.save();
    context.clip(ringPath, 'evenodd');
    for (const { x, footY, radius } of spheres) {
      context.save();
      context.translate(x + radius * .22, footY + 3);
      context.scale(radius * 1.05, radius * .27);
      const shadow = context.createRadialGradient(-.2, -.24, 0, 0, 0, 1);
      shadow.addColorStop(0, '#01090df2');
      shadow.addColorStop(.42, '#01090dbb');
      shadow.addColorStop(1, '#01090d00');
      ellipse(context, 0, 0, 1, 1, shadow);
      context.restore();
    }
    context.restore();
  }

  function prepareLayers() {
    const bounds = stage.getBoundingClientRect();
    stageHeight = bounds.height * WIDTH / bounds.width;
    const extraHeight = stageHeight - HEIGHT;
    ringY = RING_Y + extraHeight / 2;
    const planes = PLANES.map((plane, index) => ({ ...plane, y: plane.y + index * extraHeight }));
    tracks = createTracks(...planes);
    const scale = Math.min(2, Math.max(1, bounds.width / WIDTH * devicePixelRatio));
    for (const layer of [canvas, measuredCanvas, theoryCanvas, ringCanvas, ringHaloCanvas, tracksCanvas]) {
      layer.width = Math.round(WIDTH * scale);
      layer.height = Math.round(stageHeight * scale);
      layer.getContext('2d').setTransform(layer.width / WIDTH, 0, 0, layer.height / stageHeight, 0, 0);
    }
    const ring = ringCanvas.getContext('2d');
    [measuredCanvas, theoryCanvas].forEach((layer, index) => {
      const plane = planes[index];
      const planeLayer = layer.getContext('2d');
      drawPlane(planeLayer, plane);
      addGrain(planeLayer);
      stage.querySelector(plane.label).style.top = `${plane.y / stageHeight * 100}%`;
    });
    drawTracks(tracksCanvas.getContext('2d'), planes[0].y, planes[1].y);
    drawOrbitSurface(ring);
    drawOrbitHalo(ringHaloCanvas.getContext('2d'), scale);
    nodeRadius = nodes[0].offsetWidth * WIDTH / (2 * bounds.width);
    render();
  }

  function drawFlow(seconds) {
    for (const track of tracks) {
      // A triangle wave reverses travel at each end of the track.
      const phase = (seconds / track.period + track.phase) % 1;
      const progress = 1 - Math.abs(phase * 2 - 1);
      const x = track.topX + progress * (track.bottomX - track.topX);
      const y = track.topY + progress * (track.bottomY - track.topY);
      const radius = track.front ? 1.15 : .8;
      const ink = phase < .5 ? '144,252,211' : '160,210,255';

      ellipse(context, x, y, radius + 1.1, radius + 1.1, `rgba(${ink},${track.front ? .13 : .06})`);
      ellipse(context, x, y, radius, radius, `rgba(${ink},${track.front ? .93 : .63})`);
    }
  }

  function render() {
    const visualTime = motion.matches ? 0 : time / 1000;
    context.clearRect(0, 0, WIDTH, stageHeight);
    context.globalAlpha = .8;
    context.drawImage(theoryCanvas, 0, 0, WIDTH, stageHeight);
    context.globalAlpha = 1;
    const spheres = nodes.map((node, index) => {
      const angle = Math.PI / 2 + rotation - index * TOOL_ANGLE;
      const depth = (Math.sin(angle) + 1) / 2;
      const x = CENTER + RING_X * Math.cos(angle);
      const footY = ringY + RING_DEPTH * Math.sin(angle);
      const size = .78 + depth * .28;
      const radius = nodeRadius * size;
      const y = footY - radius;
      node.style.left = `${x / WIDTH * 100}%`;
      node.style.top = `${y / stageHeight * 100}%`;
      node.style.zIndex = `${Math.round(depth * 100)}`;
      node.style.setProperty('--depth-scale', size);
      return { x, y, footY, radius };
    });

    context.save();
    // Leave a small gap around each sphere when the orbits overlap in projection.
    for (const { x, y, radius } of spheres) {
      const clearance = radius + 12;
      context.beginPath();
      context.rect(0, 0, WIDTH, stageHeight);
      context.moveTo(x + clearance, y);
      context.arc(x, y, clearance, 0, TWO_PI);
      context.clip('evenodd');
    }
    context.drawImage(tracksCanvas, 0, 0, WIDTH, stageHeight);
    drawFlow(visualTime);
    context.restore();
    context.globalAlpha = .8;
    context.drawImage(measuredCanvas, 0, 0, WIDTH, stageHeight);
    context.globalAlpha = 1;
    context.drawImage(ringHaloCanvas, 0, 0, WIDTH, stageHeight);
    context.globalAlpha = .5;
    context.drawImage(ringCanvas, 0, 0, WIDTH, stageHeight);
    drawSphereShadows(spheres);
    context.globalAlpha = 1;
  }

  function select(index) {
    const focusedLink = cards[active].contains(document.activeElement);
    active = index;
    nodes.forEach((node, item) => {
      const selected = item === index;
      node.setAttribute('aria-pressed', selected);
      cards[item].hidden = !selected;
      node.classList.toggle('is-front', selected);
    });
    if (focusedLink) cards[index].querySelector('a').focus({ preventScroll: true });
  }

  function beginTurn(index, at, forward = false) {
    const target = index * TOOL_ANGLE;
    const delta = (target - rotation + 2 * TWO_PI) % TWO_PI;
    const distance = !forward && delta > Math.PI ? delta - TWO_PI : delta;
    const duration = motion.matches || Math.abs(distance) < .001 ? 0 : TURN_TIME;
    turn = { from: rotation, to: rotation + distance, at, index, duration };
    if (!duration) {
      rotation = target;
      select(index);
      turn = null;
    }
  }

  function scheduleNext(settledAt) {
    nextTurnAt = settledAt + PERIOD - TURN_TIME;
  }

  function requestFrame() {
    if (!animationFrame && !document.hidden && !motion.matches) animationFrame = requestAnimationFrame(tick);
  }

  function tick(timestamp) {
    animationFrame = 0;
    const elapsed = previousFrame === null ? 0 : timestamp - previousFrame;
    previousFrame = timestamp;
    time += elapsed;
    if (!turn && time >= nextTurnAt) {
      const reading = cards[active].contains(document.activeElement) || cards[active].matches(':hover');
      const choosingWithKeyboard = stage.querySelector('.orbit-node:focus-visible');
      if (reading || choosingWithKeyboard) scheduleNext(time);
      else {
        beginTurn((active + 1) % cards.length, nextTurnAt, true);
        if (!turn) scheduleNext(time);
      }
    }
    if (turn) {
      const progress = Math.min(1, (time - turn.at) / turn.duration);
      const eased = progress * progress * (3 - 2 * progress);
      rotation = turn.from + (turn.to - turn.from) * eased;
      if (progress === 1) {
        const settledAt = turn.at + turn.duration;
        rotation = turn.index * TOOL_ANGLE;
        select(turn.index);
        turn = null;
        scheduleNext(settledAt);
      }
    }
    render();
    requestFrame();
  }

  function choose(index) {
    beginTurn(index, time);
    scheduleNext(time);
    if (motion.matches) render();
    else requestFrame();
  }

  select(active);
  stage.classList.add('is-ready');
  nodes.forEach((node, index) => node.addEventListener('click', () => choose(index)));
  motion.addEventListener('change', () => {
    if (motion.matches) {
      cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      previousFrame = null;
      if (turn) {
        rotation = turn.index * TOOL_ANGLE;
        select(turn.index);
        turn = null;
      }
      render();
    }
    scheduleNext(time);
    requestFrame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      previousFrame = null;
    } else requestFrame();
  });
  new ResizeObserver(prepareLayers).observe(stage, { box: 'border-box' });
  prepareLayers();
  requestFrame();
})();
