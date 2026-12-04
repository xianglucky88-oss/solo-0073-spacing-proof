// Canonical identity for glyph ink under SVG fill-rule="evenodd".
//
// Two instances are the same plate when their closed subpaths cover the same
// parity-filled region in glyph coordinates.  The representation may differ in
// contour order, the point where a contour starts, traversal direction, or
// collinear split points on a straight edge.

const SIGNIFICANT_DIGITS = 6;
const EPS = 1e-7;

function numberKey(value) {
  if (!Number.isFinite(value)) throw Error('字模坐标必须是有限数。');
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function pointKey(point) {
  return [numberKey(point[0]), numberKey(point[1])];
}

function cross(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function sameStraightJoin(first, second) {
  const a = first.a;
  const b = first.b;
  const c = second.b;
  const ab = [b[0] - a[0], b[1] - a[1]];
  const bc = [c[0] - b[0], c[1] - b[1]];
  const lengthScale = Math.max(1, Math.hypot(...ab), Math.hypot(...bc));
  const collinear = Math.abs(cross(a, b, c)) <= EPS * lengthScale;
  const sameDirection = ab[0] * bc[0] + ab[1] * bc[1] >= -EPS * lengthScale;
  return collinear && sameDirection;
}

function segmentFromCommand(current, command) {
  const code = command[0];
  if (code === 'L') {
    const end = pointKey(command.slice(1, 3));
    return {type: 'L', a: pointKey(current), b: end};
  }
  if (code === 'Q') {
    const control = pointKey(command.slice(1, 3));
    const end = pointKey(command.slice(3, 5));
    return {type: 'Q', a: pointKey(current), c: control, b: end};
  }
  throw Error('仅支持 M、L、Q 轮廓命令。');
}

function commandFromSegment(segment) {
  if (segment.type === 'L') return ['L', segment.b[0], segment.b[1]];
  return ['Q', segment.c[0], segment.c[1], segment.b[0], segment.b[1]];
}

function reversedSegment(segment) {
  if (segment.type === 'L') return {type: 'L', a: segment.b, b: segment.a};
  return {type: 'Q', a: segment.b, c: segment.c, b: segment.a};
}

function removeZeroSegments(segments) {
  return segments.filter(segment => {
    const dx = segment.b[0] - segment.a[0];
    const dy = segment.b[1] - segment.a[1];
    return Math.hypot(dx, dy) > EPS;
  });
}

// Merge adjacent L segments that are two pieces of one straight edge.  The
// contour is cyclic, so the join across the end/start boundary is handled too.
function mergeStraightPieces(input) {
  let segments = removeZeroSegments(input);
  let changed = true;
  while (changed && segments.length > 1) {
    changed = false;
    const merged = [];
    for (const segment of segments) {
      const last = merged.at(-1);
      if (last && last.type === 'L' && segment.type === 'L' && sameStraightJoin(last, segment)) {
        last.b = segment.b;
        changed = true;
      } else {
        merged.push({...segment, a: [...segment.a], b: [...segment.b], c: segment.c ? [...segment.c] : undefined});
      }
    }
    if (merged.length >= 2) {
      const first = merged[0];
      const last = merged.at(-1);
      if (first.type === 'L' && last.type === 'L' && sameStraightJoin(last, first)) {
        last.b = first.b;
        merged.shift();
        changed = true;
      }
    }
    segments = merged;
  }
  return segments;
}

function degenerateQuadraticToLine(segment) {
  if (segment.type !== 'Q') return segment;
  const {a, c, b} = segment;
  const collinear = Math.abs(cross(a, c, b)) <= EPS * Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const within = Math.min(a[0], b[0]) - EPS <= c[0] && c[0] <= Math.max(a[0], b[0]) + EPS &&
    Math.min(a[1], b[1]) - EPS <= c[1] && c[1] <= Math.max(a[1], b[1]) + EPS;
  return collinear && within ? {type: 'L', a: [...a], b: [...b]} : segment;
}

function contourSegments(contour) {
  if (!Array.isArray(contour) || contour[0]?.[0] !== 'M') throw Error('闭合轮廓必须以 M 起笔。');
  const start = pointKey(contour[0].slice(1, 3));
  let current = start;
  const segments = [];
  for (const command of contour.slice(1)) {
    let segment = segmentFromCommand(current, command);
    segment = degenerateQuadraticToLine(segment);
    segments.push(segment);
    current = segment.b;
  }
  if (Math.hypot(current[0] - start[0], current[1] - start[1]) > EPS) {
    segments.push({type: 'L', a: current, b: start});
  }
  return mergeStraightPieces(segments);
}

function serializedRotation(segments, startIndex) {
  const rotated = [...segments.slice(startIndex), ...segments.slice(0, startIndex)];
  const commands = [['M', rotated[0].a[0], rotated[0].a[1]]];
  for (const segment of rotated) commands.push(commandFromSegment(segment));
  return JSON.stringify(commands);
}

function canonicalContourKey(contour) {
  const forward = contourSegments(contour);
  if (!forward.length) throw Error('轮廓没有可填充墨迹。');
  const reverse = [...forward].reverse().map(reversedSegment);
  let best = null;
  for (const sequence of [forward, reverse]) {
    for (let i = 0; i < sequence.length; i++) {
      const candidate = serializedRotation(sequence, i);
      if (best === null || candidate < best) best = candidate;
    }
  }
  return best;
}

export function inkKey(contours) {
  if (!Array.isArray(contours)) throw Error('字形轮廓必须是数组。');
  return contours.map(canonicalContourKey).sort().join('\u001f');
}

export function sameInk(leftContours, rightContours) {
  return inkKey(leftContours) === inkKey(rightContours);
}

// Return normalized command data in the same M/L/Q contract used by the SVG
// writer.  This is the representative plate geometry, not a coordinate transform.
export function canonicalContours(contours) {
  return contours.map(contour => {
    const segments = contourSegments(contour);
    const forward = segments;
    const reverse = [...segments].reverse().map(reversedSegment);
    let best = null;
    let bestCommands = null;
    for (const [orientation, sequence] of [['forward', forward], ['reverse', reverse]]) {
      for (let i = 0; i < sequence.length; i++) {
        const rotated = [...sequence.slice(i), ...sequence.slice(0, i)];
        const commands = [['M', rotated[0].a[0], rotated[0].a[1]], ...rotated.map(commandFromSegment)];
        const key = JSON.stringify(commands);
        if (best === null || key < best) {
          best = key;
          bestCommands = commands;
        }
      }
    }
    return bestCommands;
  });
}

export function hashInkKey(key) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export const INK_SIGNATURE_DIGITS = SIGNIFICANT_DIGITS;
