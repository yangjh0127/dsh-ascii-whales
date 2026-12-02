/** Per-render-spine geometry. Float64 preserves the original JS arithmetic. */
export class SpineGeometry {
  readonly data: Float64Array;
  segment = 0;
  fraction = 0;
  distance2 = Infinity;

  constructor(private nodes: number) {
    this.data = new Float64Array((nodes - 1) * 10);
  }

  prepare(spine: Float32Array) {
    const d = this.data;
    for (let k = 0; k < this.nodes - 1; k++) {
      const i = k * 10;
      const ax = spine[k * 2], ay = spine[k * 2 + 1];
      const bx = spine[k * 2 + 2], by = spine[k * 2 + 3];
      const sx = bx - ax, sy = by - ay;
      const len2 = sx * sx + sy * sy || 1;
      d[i] = ax; d[i + 1] = ay;
      d[i + 2] = sx; d[i + 3] = sy;
      d[i + 4] = len2; d[i + 5] = Math.sqrt(len2);
      d[i + 6] = Math.min(ax, bx); d[i + 7] = Math.max(ax, bx);
      d[i + 8] = Math.min(ay, by); d[i + 9] = Math.max(ay, by);
    }
  }

  /** Conservative row spans for whale silhouettes, including all sub-cell samples. */
  rowBounds(spine: Float32Array, arc: Float32Array, total: number, length: number,
    halfWidth: (s: number) => number, fin: number, peak: number,
    cw: number, ch: number, rows: number, left: Float64Array, right: Float64Array) {
    left.fill(Infinity); right.fill(-Infinity);
    for (let k = 0; k < this.nodes - 1; k++) {
      const s0 = arc[k] / total, s1 = arc[k + 1] / total;
      let radius = Math.max(halfWidth(s0), halfWidth(s1), s0 <= peak && s1 >= peak ? halfWidth(peak) : 0) * length;
      if (s0 <= .6 && s1 >= .2) radius = Math.max(radius, fin);
      if (s1 >= .84) radius = Math.max(radius, length * .22);
      // Arc storage is Float32, while projection lengths use JS doubles.
      radius += Math.max(1, length) * 1e-5;
      const x0 = Math.floor((Math.min(spine[k * 2], spine[k * 2 + 2]) - radius) / cw);
      const x1 = Math.floor((Math.max(spine[k * 2], spine[k * 2 + 2]) + radius) / cw);
      const r0 = Math.max(0, Math.floor((Math.min(spine[k * 2 + 1], spine[k * 2 + 3]) - radius) / ch));
      const r1 = Math.min(rows - 1, Math.floor((Math.max(spine[k * 2 + 1], spine[k * 2 + 3]) + radius) / ch));
      for (let r = r0; r <= r1; r++) {
        if (x0 < left[r]) left[r] = x0;
        if (x1 > right[r]) right[r] = x1;
      }
    }
  }

  nearest(px: number, py: number, relative = false) {
    const d = this.data;
    // Adjacent supersamples usually share the nearest segment. Seed the
    // bound with the previous answer, but retain original-order tie breaking.
    let segment = this.segment, i = segment * 10;
    let ax = d[i], ay = d[i + 1], sx = d[i + 2], sy = d[i + 3];
    let fraction = Math.min(1, Math.max(0, ((px - ax) * sx + (py - ay) * sy) / d[i + 4]));
    let best = relative ? (px - ax - sx * fraction) ** 2 + (py - ay - sy * fraction) ** 2
      : (px - (ax + sx * fraction)) ** 2 + (py - (ay + sy * fraction)) ** 2;
    let limit = best + Math.max(1, best) * 1e-12;
    for (let k = 0; k < this.nodes - 1; k++) {
      if (k === segment) continue;
      i = k * 10;
      // A conservative box bound rejects projections, never samples.
      const dx = px < d[i + 6] ? d[i + 6] - px : px > d[i + 7] ? px - d[i + 7] : 0;
      const dy = py < d[i + 8] ? d[i + 8] - py : py > d[i + 9] ? py - d[i + 9] : 0;
      if (dx * dx + dy * dy > limit) continue;
      ax = d[i]; ay = d[i + 1]; sx = d[i + 2]; sy = d[i + 3];
      const u = Math.min(1, Math.max(0, ((px - ax) * sx + (py - ay) * sy) / d[i + 4]));
      // Keep each upstream painter's subtraction order, including rounding.
      const d2 = relative ? (px - ax - sx * u) ** 2 + (py - ay - sy * u) ** 2
        : (px - (ax + sx * u)) ** 2 + (py - (ay + sy * u)) ** 2;
      if (d2 < best || (d2 === best && k < segment)) {
        best = d2; segment = k; fraction = u;
        limit = best + Math.max(1, best) * 1e-12;
      }
    }
    this.distance2 = best;
    this.segment = segment;
    this.fraction = fraction;
  }
}
