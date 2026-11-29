// scoreSolver.ts — 지필평가 배점 계산기 · 100점 자동 맞추기 엔진
// 대전이문고등학교 Jennifer Hwang · 개선판
//
// 핵심 아이디어
//  - 모든 점수를 0.1점 단위 "정수"로 바꿔 계산 → 부동소수점 오차 없음
//  - 난이도별 문항 수 분포를 반영해 '이상적인 기준점수'를 먼저 구함
//  - 그 주변에서 아래 조건을 모두 만족하는 조합을 탐색하고,
//    난이도 간격이 입력값과 가장 비슷한 것을 고름
//      ① 선다형 합계 = 선다형 총점 (정확히)
//      ② A > B > C > D > E (역전·동점 없음)
//      ③ 정수 배점 금지(옵션, 기존 앱 규칙과 동일)
//      ④ 0점 초과, 최대 배점 이하(입력 시)
//  - 같은 난이도 문항을 모두 같은 점수로는 절대 맞출 수 없는 경우
//    (예: 문항 수 분포가 전부 3의 배수인데 총점이 100점)에만
//    한 난이도 안의 일부 문항을 0.1~0.3점 조정해서 맞춤

export type Level = "A" | "B" | "C" | "D" | "E";
export const LEVELS: Level[] = ["A", "B", "C", "D", "E"];
const WEIGHT: Record<Level, number> = { A: 2, B: 1, C: 0, D: -1, E: -2 };

export interface SolveInput {
  total: number;                       // 선다형 총점 (예: 70)
  difficulties: (Level | "")[];         // 문항별 난이도 (문항 순서대로)
  gap: number;                         // 난이도별 점수 차이 (예: 0.2)
  maxScore?: number;                   // 문항 최대 배점 (0 또는 미입력 = 제한 없음)
  avoidInteger?: boolean;              // 정수 배점 금지 (기본 true)
}

export interface SolveResult {
  ok: boolean;
  message: string;
  baseScores: Record<Level, number>;   // 난이도별 기준 점수 (해당 난이도가 없으면 0)
  scores: number[];                    // 문항별 최종 배점 (입력 순서와 동일)
  total: number;
  deficit: number;                     // 0이면 성공
  counts: Record<Level, number>;
  actualGaps: string[];                // 예: ["A-B 0.2", "B-C 0.2", ...]
  adjustedItems: number[];             // 같은 난이도 안에서 따로 조정된 문항 번호(1부터)
  warnings: string[];
}

const toU = (x: number) => Math.round(x * 10);   // 점 → 0.1점 단위 정수
const toP = (u: number) => u / 10;               // 0.1점 단위 → 점

interface Candidate {
  x: number[];                // 존재하는 난이도별 점수(단위)
  cost: number;
  split?: { li: number; delta: number; count: number };
}

export function solveScores(inp: SolveInput): SolveResult {
  const avoidInt = inp.avoidInteger !== false;
  const warnings: string[] = [];
  const counts: Record<Level, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  inp.difficulties.forEach((d) => { if (d) counts[d]++; });
  const n = inp.difficulties.length;
  const empty = (msg: string): SolveResult => ({
    ok: false, message: msg, baseScores: { A: 0, B: 0, C: 0, D: 0, E: 0 },
    scores: inp.difficulties.map(() => 0), total: 0, deficit: inp.total, counts,
    actualGaps: [], adjustedItems: [], warnings,
  });

  if (n === 0) return empty("선다형 문항이 없습니다.");
  if (inp.difficulties.some((d) => !d)) return empty("모든 문항의 난이도를 선택해주세요.");
  if (!(inp.total > 0)) return empty("선다형 총점을 입력해주세요.");

  const T = toU(inp.total);
  const cap = inp.maxScore && inp.maxScore > 0 ? toU(inp.maxScore) : Infinity;
  const present = LEVELS.filter((k) => counts[k] > 0);
  const c = present.map((k) => counts[k]);
  const w = present.map((k) => WEIGHT[k]);
  const L = present.length;
  const S = c.reduce((s, ci, j) => s + ci * w[j], 0);

  // 정수 금지라면 최대 배점이 정수일 때 실제 상한은 0.1점 낮음 (예: 5점 → 4.9점)
  const effCap = avoidInt && cap < Infinity && cap % 10 === 0 ? cap - 1 : cap;
  // 평균 배점이 최대 배점보다 크면 수학적으로 불가능
  if (T / n > effCap) {
    if (T / n <= cap) return empty(`정수 배점 금지 규칙 때문에 최대 배점 ${inp.maxScore}점은 실제로 ${toP(effCap)}점까지만 쓸 수 있어, ${n}문항으로 ${inp.total}점을 채울 수 없습니다.`);
    return empty(`최대 배점 ${inp.maxScore}점으로는 ${n}문항에 ${inp.total}점을 채울 수 없습니다. (문항당 평균 ${(inp.total / n).toFixed(2)}점 필요)`);
  }

  // 1) 이상적인 간격과 기준점수 (실수, 0.1점 단위)
  let D = toU(inp.gap);
  if (cap < Infinity) {
    const topW = w[0];
    const denom = topW - S / n;          // 최상위 난이도가 평균보다 얼마나 위에 있는지(간격 배수)
    if (denom > 0) {
      const maxD = (effCap - T / n) / denom;
      if (maxD < D) {
        warnings.push(`최대 배점 ${inp.maxScore}점을 지키기 위해 난이도 간격을 ${inp.gap}점보다 좁혔습니다.`);
        D = maxD;
      }
    }
  }
  const m = (T - D * S) / n;
  const ideal = w.map((wj) => m + wj * D);

  const isBad = (u: number) =>
    u <= 0 || u > cap || (avoidInt && u % 10 === 0);
  const minGap = toU(inp.gap) > 0 ? 1 : 0;

  const costOf = (x: number[]) => {
    let cost = 0;
    for (let j = 0; j + 1 < L; j++) {
      const target = (w[j] - w[j + 1]) * D;
      const g = x[j] - x[j + 1];
      cost += 100 * (g - target) ** 2;
    }
    for (let j = 0; j < L; j++) cost += (x[j] - ideal[j]) ** 2;
    return cost;
  };

  const orderOk = (x: number[], j: number) => j === 0 || x[j - 1] - x[j] >= minGap;

  // 2) 탐색: 앞의 L-1개 난이도는 이상값 ±R 범위에서, 마지막 난이도는 합계로 결정
  const search = (R: number, allowSplit: boolean): Candidate | null => {
    let best: Candidate | null = null;
    const x = new Array(L).fill(0);
    const lastIdx = L - 1;
    const rec = (j: number, partial: number) => {
      if (j === lastIdx) {
        const rest = T - partial;
        const exact = rest / c[lastIdx];
        const tryLast = (xl: number, split?: Candidate["split"]) => {
          x[lastIdx] = xl;
          if (isBad(xl) || !orderOk(x, lastIdx)) return;
          let cost = costOf(x);
          if (split) cost += 10000 + split.count * 50 + Math.abs(split.delta) * 200;
          if (!best || cost < best.cost) best = { x: [...x], cost, split };
        };
        if (Number.isInteger(exact)) tryLast(exact);
        else if (allowSplit) {
          for (const xl of [Math.floor(exact), Math.ceil(exact)]) {
            x[lastIdx] = xl;
            const res = T - partial - c[lastIdx] * xl;     // 남는 0.1점 단위
            trySplits(xl, res, tryLast);
          }
        }
        return;
      }
      const lo = Math.ceil(ideal[j] - R), hi = Math.floor(ideal[j] + R);
      for (let v = lo; v <= hi; v++) {
        if (isBad(v)) continue;
        x[j] = v;
        if (!orderOk(x, j)) continue;
        rec(j + 1, partial + c[j] * v);
      }
    };
    // 한 난이도 안의 일부 문항만 ±delta 조정해서 잔여분(res)을 흡수
    const trySplits = (xl: number, res: number, tryLast: (xl: number, s?: Candidate["split"]) => void) => {
      if (res === 0) return;
      x[lastIdx] = xl;
      for (let li = 0; li < L; li++) {
        for (const delta of [1, -1, 2, -2, 3, -3]) {
          if (res % delta !== 0) continue;
          const count = res / delta;
          if (count < 1 || count >= c[li]) continue;
          const v = x[li] + delta;
          if (isBad(v)) continue;
          // 조정된 문항도 위·아래 난이도와 역전되면 안 됨
          if (li > 0 && x[li - 1] - Math.max(v, x[li]) < minGap) continue;
          if (li < L - 1 && Math.min(v, x[li]) - x[li + 1] < minGap) continue;
          tryLast(xl, { li, delta, count });
        }
      }
    };
    if (L === 1) {
      // 난이도가 하나뿐이면 x = T / c
      const exact = T / c[0];
      if (Number.isInteger(exact) && !isBad(exact)) return { x: [exact], cost: 0 };
      if (!allowSplit) return null;
      let b: Candidate | null = null;
      for (const xl of [Math.floor(exact), Math.ceil(exact)]) {
        const res = T - c[0] * xl;
        for (const delta of [1, -1, 2, -2, 3, -3]) {
          if (res % delta) continue;
          const count = res / delta;
          if (count < 1 || count >= c[0] || isBad(xl) || isBad(xl + delta)) continue;
          const cost = count * 50 + Math.abs(delta) * 200;
          if (!b || cost < b.cost) b = { x: [xl], cost, split: { li: 0, delta, count } };
        }
      }
      return b;
    }
    rec(0, 0);
    return best;
  };

  let best: Candidate | null = null;
  const radii = L >= 5 ? [8, 15] : [10, 20, 40];
  for (const R of radii) { best = search(R, false); if (best) break; }
  if (!best) {
    for (const R of radii) { best = search(R, true); if (best) break; }
    if (best) warnings.push("현재 난이도 분포로는 같은 난이도 문항을 모두 같은 점수로 100점에 맞출 수 없어, 한 난이도의 일부 문항만 0.1~0.3점 조정했습니다. (원하지 않으면 문항 1~2개의 난이도를 바꿔 보세요)");
  }
  if (!best) return empty("조건(최대 배점·정수 금지·난이도 간격)을 모두 만족하는 배점을 찾지 못했습니다. 최대 배점을 올리거나 난이도 간격을 줄여 보세요.");

  // 3) 결과 조립
  const baseScores: Record<Level, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  present.forEach((k, j) => (baseScores[k] = toP(best!.x[j])));
  const scoresU = inp.difficulties.map((d) => best!.x[present.indexOf(d as Level)]);
  const adjustedItems: number[] = [];
  if (best.split) {
    const lv = present[best.split.li];
    let left = best.split.count;
    // 해당 난이도의 뒤쪽 문항부터 조정
    for (let q = inp.difficulties.length - 1; q >= 0 && left > 0; q--) {
      if (inp.difficulties[q] === lv) { scoresU[q] += best.split.delta; adjustedItems.unshift(q + 1); left--; }
    }
  }
  const totalU = scoresU.reduce((s, v) => s + v, 0);
  const actualGaps: string[] = [];
  for (let j = 0; j + 1 < L; j++) actualGaps.push(`${present[j]}-${present[j + 1]} ${toP(best.x[j] - best.x[j + 1])}`);
  const targetGapU = toU(inp.gap);
  for (let j = 0; j + 1 < L; j++) {
    const want = (w[j] - w[j + 1]) * targetGapU;
    if (Math.abs(best.x[j] - best.x[j + 1] - want) > 1) {   // 0.1점 차이는 100점 맞춤을 위해 허용
      warnings.push(`난이도 간격이 입력값과 일부 다릅니다: ${actualGaps.join(", ")}`);
      break;
    }
  }

  return {
    ok: totalU === T, message: totalU === T ? `선다형 합계 ${inp.total}점에 정확히 맞췄습니다.` : "합계가 맞지 않습니다.",
    baseScores, scores: scoresU.map(toP), total: toP(totalU), deficit: toP(T - totalU),
    counts, actualGaps, adjustedItems, warnings: [...new Set(warnings)],
  };
}

// 서술형 기본 배점: 총점을 0.1점 단위로 나눠 합계가 정확히 맞도록 배분
export function splitWritten(total: number, count: number): number[] {
  if (count <= 0) return [];
  const T = toU(total), base = Math.floor(T / count), rem = T - base * count;
  return Array.from({ length: count }, (_, i) => toP(base + (i < rem ? 1 : 0)));
}
