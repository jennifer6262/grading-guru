import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Calculator, RefreshCw, Sparkles, Download, Percent, Check } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { solveScores, splitWritten } from "@/lib/scoreSolver";

type Difficulty = "A" | "B" | "C" | "D" | "E" | "";

interface Question {
  id: number;
  difficulty: Difficulty;
  score: number;
}

interface WrittenQuestion {
  id: number;
  maxScore: number;
  partialScores: string;
}

interface CalculationResult {
  questions: Question[];
  totalScore: number;
  deficit: number;
  baseScores: Record<string, number>;
  difficultyCounts: Record<string, number>;
  difficultyPercentages: Record<string, string>;
}

const Index = () => {
  const [totalScore, setTotalScore] = useState<number>(0);
  const [questionCount, setQuestionCount] = useState<number>(0);
  const [scoreDiff, setScoreDiff] = useState<number>(0);
  const [maxScore, setMaxScore] = useState<number>(0);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [result, setResult] = useState<CalculationResult | null>(null);

  // 소수점이 0이면 정수로, 아니면 소수점 한 자리로 표시
  const formatScore = (score: number): string => {
    return score % 1 === 0 ? score.toString() : score.toFixed(1);
  };

  // 배점 계산 시 소수 첫째 자리까지 반올림하고, 소수 부분이 0이면 약간 위/아래로 조정해 동점 최소화
  const normalizeScore = (score: number, bias: "up" | "down" = "up"): number => {
    const rounded = Number(score.toFixed(1));
    const fractional = rounded % 1;
    if (Math.abs(fractional) < 0.0001) {
      return bias === "up" ? rounded + 0.1 : rounded - 0.1;
    }
    return rounded;
  };

  const [writtenScore, setWrittenScore] = useState<number>(0);
  const [writtenQuestionCount, setWrittenQuestionCount] = useState<number>(0);
  const [writtenQuestions, setWrittenQuestions] = useState<WrittenQuestion[]>([]);

  const [totalScoreInput, setTotalScoreInput] = useState("");
  const [questionCountInput, setQuestionCountInput] = useState("");
  const [scoreDiffInput, setScoreDiffInput] = useState("");
  const [maxScoreInput, setMaxScoreInput] = useState("");
  const [writtenScoreInput, setWrittenScoreInput] = useState("");
  const [writtenQuestionCountInput, setWrittenQuestionCountInput] = useState("");

  // 비율 입력 모드 상태
  const [useRatioMode, setUseRatioMode] = useState(false);
  const [ratios, setRatios] = useState({
    A: 20,
    B: 20,
    C: 20,
    D: 20,
    E: 20,
  });
  const [ratioInputs, setRatioInputs] = useState({
    A: "20",
    B: "20",
    C: "20",
    D: "20",
    E: "20",
  });

  const writtenAllocatedTotal: number =
    writtenQuestions.length > 0
      ? writtenQuestions.reduce((sum, w) => sum + (Number(w.maxScore) || 0), 0)
      : writtenScore;

  const writtenDeficit: number = writtenScore - writtenAllocatedTotal;

  const combinedPlannedTotal = totalScore + writtenScore;
  const combinedAllocatedTotal = (result?.totalScore ?? 0) + writtenAllocatedTotal;

  const createRows = () => {
    const newQuestions: Question[] = Array.from({ length: questionCount }, (_, i) => ({
      id: i + 1,
      difficulty: "",
      score: 0,
    }));
    setQuestions(newQuestions);
    setResult(null);
    toast.success(`${questionCount}개의 선다형 문항이 생성되었습니다`);
  };

  const createRowsByRatio = () => {
    if (questionCount <= 0) {
      toast.error("선다형 문항 수를 먼저 입력해주세요");
      return;
    }

    const totalRatio = Object.values(ratios).reduce((sum, r) => sum + r, 0);
    if (Math.abs(totalRatio - 100) > 0.01) {
      toast.error(`비율의 합이 100%가 되어야 합니다 (현재: ${totalRatio.toFixed(1)}%)`);
      return;
    }

    const difficulties: Difficulty[] = ["A", "B", "C", "D", "E"];
    const middleDifficulties: Difficulty[] = ["B", "C", "D"];

    // 1단계: A과 E를 먼저 확정 (floor 사용)
    const counts: Record<string, number> = {
      A: Math.floor((questionCount * ratios.A) / 100),
      E: Math.floor((questionCount * ratios.E) / 100),
      B: 0,
      C: 0,
      D: 0,
    };

    // 2단계: A과 E를 제외한 남은 문항 수 계산
    const remainingQuestions = questionCount - counts.A - counts.E;

    // 3단계: B, C, D의 비율 합계
    const middleRatioSum = ratios.B + ratios.C + ratios.D;

    // 4단계: 남은 문항을 중상/중/중하에 비율에 맞게 배분
    if (middleRatioSum > 0 && remainingQuestions > 0) {
      const middleExactCounts = middleDifficulties.map((d) => ({
        difficulty: d,
        exact: (remainingQuestions * ratios[d]) / middleRatioSum,
        floor: Math.floor((remainingQuestions * ratios[d]) / middleRatioSum),
        remainder: ((remainingQuestions * ratios[d]) / middleRatioSum) % 1,
      }));

      // floor로 초기 할당
      let allocated = 0;
      middleExactCounts.forEach((item) => {
        counts[item.difficulty] = item.floor;
        allocated += item.floor;
      });

      // 남은 개수를 나머지가 큰 순서대로 배분
      const stillRemaining = remainingQuestions - allocated;
      if (stillRemaining > 0) {
        middleExactCounts
          .sort((a, b) => b.remainder - a.remainder)
          .slice(0, stillRemaining)
          .forEach((item) => {
            counts[item.difficulty] += 1;
          });
      }
    }

    // 문항 생성
    const newQuestions: Question[] = [];
    let id = 1;
    difficulties.forEach((difficulty) => {
      for (let i = 0; i < counts[difficulty]; i++) {
        newQuestions.push({ id: id++, difficulty, score: 0 });
      }
    });

    setQuestions(newQuestions);
    setResult(null);
    toast.success(`비율에 따라 ${questionCount}개의 선다형 문항이 생성되었습니다`, {
      description: `A:${counts.A}개, B:${counts.B}개, C:${counts.C}개, D:${counts.D}개, E:${counts.E}개`,
    });
  };

  const createWrittenRows = () => {
    if (writtenQuestionCount <= 0) {
      toast.error("서술형 문항 수를 먼저 1 이상으로 입력해주세요");
      return;
    }

    // 합계가 서술형 총점과 정확히 같도록 0.1점 단위로 배분 (예: 20점·3문항 → 6.7, 6.7, 6.6)
    const defaultScores = splitWritten(writtenScore, writtenQuestionCount);

    const newWrittenQuestions: WrittenQuestion[] = Array.from({ length: writtenQuestionCount }, (_, i) => ({
      id: i + 1,
      maxScore: defaultScores[i],
      partialScores: "",
    }));

    setWrittenQuestions(newWrittenQuestions);
    toast.success(`${writtenQuestionCount}개의 서술형 문항 배점 행이 생성되었습니다`);
  };

  const autoFillDifficulty = () => {
    if (questions.length === 0) {
      toast.error("먼저 선다형 문항을 생성해주세요");
      return;
    }

    const pattern: Difficulty[] = ["A", "B", "C", "D", "E"];
    const updated = questions.map((q, i) => ({
      ...q,
      difficulty: pattern[i % pattern.length],
    }));
    setQuestions(updated);
    toast.success("난이도가 자동으로 채워졌습니다");
  };

  const updateDifficulty = (id: number, difficulty: Difficulty) => {
    const newQuestions = questions.map((q) => {
      if (q.id === id) {
        // 난이도가 변경되면 해당 난이도의 기준 점수로 업데이트
        const newScore = result?.baseScores[difficulty] || 0;
        return { ...q, difficulty, score: newScore };
      }
      return q;
    });

    setQuestions(newQuestions);

    // 3단계 결과 즉시 업데이트
    if (result) {
      const newTotalScore = newQuestions.reduce((sum, q) => sum + q.score, 0);
      const newDeficit = totalScore - newTotalScore;

      // 난이도별 문항 수 재계산
      const newCounts: Record<string, number> = {
        A: 0,
        B: 0,
        C: 0,
        D: 0,
        E: 0,
      };

      newQuestions.forEach((q) => {
        if (q.difficulty) newCounts[q.difficulty]++;
      });

      // 비율 재계산
      const newPercentages: Record<string, string> = {};
      Object.keys(newCounts).forEach((key) => {
        const count = newCounts[key];
        const percentage = newQuestions.length > 0 ? (count / newQuestions.length) * 100 : 0;
        newPercentages[key] = percentage.toFixed(1) + "%";
      });

      setResult({
        ...result,
        questions: newQuestions,
        totalScore: newTotalScore,
        deficit: newDeficit,
        difficultyCounts: newCounts,
        difficultyPercentages: newPercentages,
      });
    }
  };

  const updateQuestionScore = (id: number, value: string) => {
    const numeric = Number(value);
    const newQuestions = questions.map((q) => (q.id === id ? { ...q, score: isNaN(numeric) ? 0 : numeric } : q));
    setQuestions(newQuestions);

    // 3단계 결과 즉시 업데이트
    if (result) {
      const newTotalScore = newQuestions.reduce((sum, q) => sum + q.score, 0);
      const newDeficit = totalScore - newTotalScore;

      setResult({
        ...result,
        questions: newQuestions,
        totalScore: newTotalScore,
        deficit: newDeficit,
      });
    }
  };

  const updateWrittenMaxScore = (id: number, value: string) => {
    const numeric = Number(value);
    setWrittenQuestions((prev) =>
      prev.map((w) => (w.id === id ? { ...w, maxScore: isNaN(numeric) ? 0 : numeric } : w)),
    );
  };

  const updateWrittenPartialScores = (id: number, value: string) => {
    setWrittenQuestions((prev) => prev.map((w) => (w.id === id ? { ...w, partialScores: value } : w)));
  };

  const calculateScores = () => {
    if (questions.length === 0) {
      toast.error("먼저 선다형 문항을 생성해주세요");
      return;
    }

    if (questions.some((q) => !q.difficulty)) {
      toast.error("모든 선다형 문항의 난이도를 선택해주세요");
      return;
    }

    let baseScores: Record<string, number>;

    // 최대 배점이 입력된 경우
    if (maxScore > 0) {
      baseScores = {
        A: maxScore,
        B: maxScore - scoreDiff,
        C: maxScore - 2 * scoreDiff,
        D: maxScore - 3 * scoreDiff,
        E: maxScore - 4 * scoreDiff,
      };
      toast.success("최대 배점 기준으로 계산되었습니다", {
        description: `상: ${maxScore}점에서 시작`,
      });
    }
    // 기본 계산 방식
    else {
      // 입력값이 아니라 실제 생성된 문항 행 개수 기준
      const baseMiddle = totalScore / questions.length;
      baseScores = {
        A: baseMiddle + 2 * scoreDiff,
        B: baseMiddle + scoreDiff,
        C: baseMiddle,
        D: baseMiddle - scoreDiff,
        E: baseMiddle - 2 * scoreDiff,
      };
    }

    // 난이도별 기본 배점을 정리: 소수 첫째 자리, 소수 부분이 0이면 약간씩 올리거나 내려서 동점 최소화
    const biasMap: Record<string, "up" | "down"> = {
      A: "up",
      B: "up",
      C: "up",
      D: "down",
      E: "down",
    };
    (Object.keys(baseScores) as (keyof typeof baseScores)[]).forEach((key) => {
      baseScores[key] = normalizeScore(baseScores[key], biasMap[key] ?? "up");
    });

    const counts: Record<string, number> = {
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
    };

    questions.forEach((q) => {
      if (q.difficulty) counts[q.difficulty]++;
    });

    const updatedQuestions = questions.map((q) => ({
      ...q,
      score: baseScores[q.difficulty] || 0,
    }));

    const calculatedTotal = updatedQuestions.reduce((sum, q) => sum + q.score, 0);
    const deficit = totalScore - calculatedTotal;

    const percentages: Record<string, string> = {};
    Object.keys(counts).forEach((key) => {
      const count = counts[key];
      const percentage = questions.length > 0 ? (count / questions.length) * 100 : 0;
      percentages[key] = percentage.toFixed(1) + "%";
    });

    setQuestions(updatedQuestions);
    setResult({
      questions: updatedQuestions,
      totalScore: calculatedTotal,
      deficit,
      baseScores,
      difficultyCounts: counts,
      difficultyPercentages: percentages,
    });

    if (Math.abs(deficit) < 0.01) {
      toast.success("선다형 배점이 총점과 정확히 맞습니다");
    } else {
      toast.info(`선다형 합계가 총점과 ${formatScore(Math.abs(deficit))}점 차이 납니다`, {
        description: "100점 자동 맞추기를 누르거나 일부 문항의 난이도를 바꿔 보세요.",
      });
    }
  };

  const autoAdjustTo100 = () => {
    if (!result) {
      toast.error("먼저 배점을 계산해주세요");
      return;
    }
    if (Math.abs(result.deficit) < 0.01) {
      toast.info("이미 총점에 맞춰져 있습니다");
      return;
    }

    // 0.1점 단위 정수 탐색으로 총점·난이도 순서·정수 금지·최대 배점을 동시에 만족하는 배점을 찾음
    const res = solveScores({
      total: totalScore,
      difficulties: questions.map((q) => q.difficulty),
      gap: scoreDiff,
      maxScore,
    });

    if (!res.ok) {
      toast.error(res.message, { duration: 8000 });
      return;
    }

    const updatedQuestions = questions.map((q, i) => ({ ...q, score: res.scores[i] }));
    setQuestions(updatedQuestions);
    setResult({
      questions: updatedQuestions,
      totalScore: res.total,
      deficit: res.deficit,
      baseScores: res.baseScores,
      difficultyCounts: res.counts,
      difficultyPercentages: result.difficultyPercentages,
    });

    toast.success(res.message, {
      description:
        `간격: ${res.actualGaps.join(", ")}` +
        (res.adjustedItems.length ? ` | 개별 조정 문항: ${res.adjustedItems.join(", ")}번` : ""),
      duration: 6000,
    });
    res.warnings.forEach((w) => toast.warning(w, { duration: 8000 }));
  };
  const reset = () => {
    setQuestions([]);
    setResult(null);
    setWrittenQuestions([]);
    toast.info("입력이 초기화되었습니다");
  };

  const downloadExcel = () => {
    if (!result) {
      toast.error("먼저 배점을 계산해주세요");
      return;
    }

    // 워크북 생성
    const wb = XLSX.utils.book_new();

    // 1. 기본 설정 시트
    const settingsData = [
      ["지필평가 배점 계산 결과"],
      [],
      ["기본 설정"],
      ["선다형 총점", totalScore.toString()],
      ["선다형 문항 수", questionCount.toString()],
      ["난이도별 점수 차이", scoreDiff.toString()],
      ["서술형 총점", writtenScore.toString()],
      ["서술형 문항 수", writtenQuestionCount.toString()],
      [],
      ["결과 요약"],
      ["선다형 배점 합계", result.totalScore.toFixed(1)],
      ["선다형 부족값", result.deficit.toFixed(1)],
      ["서술형 배점 합계", writtenAllocatedTotal.toFixed(1)],
      ["서술형 부족값", writtenDeficit.toFixed(1)],
      ["지필평가 총점", combinedAllocatedTotal.toFixed(1)],
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(settingsData);
    XLSX.utils.book_append_sheet(wb, ws1, "기본설정");

    // 2. 선다형 문항 시트
    const multipleChoiceData = [["선다형 문항 배점표"], [], ["문항 번호", "난이도", "배점"]];
    questions.forEach((q) => {
      multipleChoiceData.push([q.id.toString(), q.difficulty, q.score.toFixed(1)]);
    });
    multipleChoiceData.push([]);
    multipleChoiceData.push(["합계", "", result.totalScore.toFixed(1)]);

    const ws2 = XLSX.utils.aoa_to_sheet(multipleChoiceData);
    XLSX.utils.book_append_sheet(wb, ws2, "선다형문항");

    // 3. 난이도별 기준 점수 시트
    const difficultyScoresData = [["난이도별 기준 점수"], [], ["난이도", "기준 점수", "문항 수", "비율"]];
    Object.entries(result.baseScores).forEach(([difficulty, score]) => {
      difficultyScoresData.push([
        difficulty,
        score.toFixed(1),
        result.difficultyCounts[difficulty].toString(),
        result.difficultyPercentages[difficulty],
      ]);
    });
    const ws3 = XLSX.utils.aoa_to_sheet(difficultyScoresData);
    XLSX.utils.book_append_sheet(wb, ws3, "난이도별점수");

    // 4. 서술형 문항 시트 (있는 경우)
    if (writtenQuestions.length > 0) {
      const writtenData = [["서술형 문항 배점표"], [], ["문항 번호", "배점", "부분점수"]];
      writtenQuestions.forEach((w) => {
        writtenData.push([w.id.toString(), w.maxScore.toFixed(1), w.partialScores]);
      });
      writtenData.push([]);
      writtenData.push(["합계", writtenAllocatedTotal.toFixed(1), ""]);

      const ws4 = XLSX.utils.aoa_to_sheet(writtenData);
      XLSX.utils.book_append_sheet(wb, ws4, "서술형문항");
    }

    // 파일 다운로드
    const fileName = `지필평가_배점표_${new Date().toLocaleDateString("ko-KR").replace(/\. /g, "-").replace(".", "")}.xlsx`;
    XLSX.writeFile(wb, fileName);

    toast.success("엑셀 파일이 다운로드되었습니다");
  };

  const LEVELS: Difficulty[] = ["A", "B", "C", "D", "E"];
  const ratioSum = Object.values(ratios).reduce((sum, r) => sum + r, 0);
  const ratioOk = Math.abs(ratioSum - 100) < 0.01;
  const markedCount = questions.filter((q) => q.difficulty).length;
  const mcBalanced = result ? Math.abs(result.deficit) < 0.01 : false;
  const writtenBalanced = Math.abs(writtenDeficit) < 0.01;
  const isIntegerScore = (s: number) => s > 0 && Math.abs(s - Math.round(s)) < 1e-9;
  const integerItems = result ? questions.filter((q) => isIntegerScore(q.score)).map((q) => q.id) : [];

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    placeholder: string,
    step?: string,
    hint?: string,
  ) => (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="num h-10 bg-card text-base"
      />
      {hint && <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );

  const diffLabel = (d: Difficulty) =>
    ({ A: "상", B: "중상", C: "중", D: "중하", E: "하" })[d as "A" | "B" | "C" | "D" | "E"] ?? "";

  return (
    <div className="min-h-screen px-3 pb-10 pt-6 md:px-6 md:pt-10">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 md:mb-8">
          <p className="text-sm text-muted-foreground">대전이문고등학교</p>
          <h1 className="mt-1 font-serif text-3xl font-bold tracking-tight md:text-[2.75rem] md:leading-tight">
            지필평가 배점 계산기
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
            문항 수와 난이도만 정하면 소수 배점으로 총점을 정확히 맞춰 드립니다.
          </p>
          <div className="mt-5" style={{ borderTop: "3px double hsl(var(--foreground) / 0.8)" }} />
        </header>

        <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
          {/* ── 설정 패널 ── */}
          <aside className="sheet p-5 md:p-6 lg:sticky lg:top-6">
            <h2 className="mb-5 flex items-center gap-2 font-serif text-xl font-bold">
              <Calculator className="h-5 w-5 text-primary" aria-hidden />
              기본 설정
            </h2>

            <div className="field-group">
              <h3 className="field-group-title">선다형</h3>
              <div className="grid grid-cols-2 gap-3">
                {numberField(
                  "totalScore",
                  "총점",
                  totalScoreInput,
                  (v) => {
                    setTotalScoreInput(v);
                    setTotalScore(v === "" ? 0 : Number(v) || 0);
                  },
                  "예: 70",
                )}
                {numberField(
                  "questionCount",
                  "문항 수",
                  questionCountInput,
                  (v) => {
                    setQuestionCountInput(v);
                    setQuestionCount(v === "" ? 0 : Number(v) || 0);
                  },
                  "예: 20",
                )}
                {numberField(
                  "scoreDiff",
                  "난이도별 점수 차이",
                  scoreDiffInput,
                  (v) => {
                    setScoreDiffInput(v);
                    setScoreDiff(v === "" ? 0 : Number(v) || 0);
                  },
                  "예: 0.2",
                  "0.1",
                )}
                {numberField(
                  "maxScore",
                  "문항 최대 배점",
                  maxScoreInput,
                  (v) => {
                    setMaxScoreInput(v);
                    setMaxScore(v === "" ? 0 : Number(v) || 0);
                  },
                  "제한 없음",
                  "0.1",
                )}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                최대 배점을 넣으면, 100점 자동 맞추기에서 그 점수를 넘지 않도록 난이도 간격이 좁아질 수 있습니다.
              </p>

              <div className="mt-4 flex items-center justify-between rounded-md bg-muted px-3 py-2.5">
                <label htmlFor="ratio-mode" className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <Percent className="h-4 w-4 text-primary" aria-hidden />
                  난이도 비율로 문항 만들기
                </label>
                <Switch id="ratio-mode" checked={useRatioMode} onCheckedChange={setUseRatioMode} />
              </div>

              {useRatioMode && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-5 gap-1.5">
                    {LEVELS.map((d) => (
                      <div key={d}>
                        <label htmlFor={`ratio-${d}`} className="mb-1 block text-center text-xs font-semibold text-primary">
                          {d}
                        </label>
                        <Input
                          id={`ratio-${d}`}
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          value={ratioInputs[d as keyof typeof ratioInputs]}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRatioInputs((prev) => ({ ...prev, [d]: v }));
                            setRatios((prev) => ({ ...prev, [d]: v === "" ? 0 : Number(v) || 0 }));
                          }}
                          className="num h-9 px-1 text-center"
                          aria-label={`${d} 난이도 비율(%)`}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                    {LEVELS.map((d, i) => (
                      <div
                        key={d}
                        style={{
                          width: `${Math.max(0, ratios[d as keyof typeof ratios]) / Math.max(ratioSum, 100) * 100}%`,
                          background: `hsl(333 71% ${32 + i * 12}%)`,
                        }}
                      />
                    ))}
                  </div>
                  <p className={`text-right text-xs font-semibold num ${ratioOk ? "text-[hsl(var(--ok))]" : "text-destructive"}`}>
                    합계 {ratioSum.toFixed(1)}%{ratioOk ? "" : " (100%가 되어야 합니다)"}
                  </p>
                </div>
              )}

              <div className="mt-4 grid gap-2">
                {useRatioMode ? (
                  <Button onClick={createRowsByRatio} className="h-10 w-full">
                    비율대로 선다형 문항 만들기
                  </Button>
                ) : (
                  <>
                    <Button onClick={createRows} className="h-10 w-full">
                      선다형 문항 만들기
                    </Button>
                    <Button onClick={autoFillDifficulty} variant="outline" className="h-10 w-full">
                      <Sparkles className="mr-2 h-4 w-4" aria-hidden />
                      난이도 예시로 채우기
                    </Button>
                  </>
                )}
              </div>
            </div>

            <div className="field-group">
              <h3 className="field-group-title">서술형</h3>
              <div className="grid grid-cols-2 gap-3">
                {numberField(
                  "writtenScore",
                  "총점",
                  writtenScoreInput,
                  (v) => {
                    setWrittenScoreInput(v);
                    setWrittenScore(v === "" ? 0 : Number(v) || 0);
                  },
                  "예: 30",
                )}
                {numberField(
                  "writtenQuestionCount",
                  "문항 수",
                  writtenQuestionCountInput,
                  (v) => {
                    setWrittenQuestionCountInput(v);
                    setWrittenQuestionCount(v === "" ? 0 : Number(v) || 0);
                  },
                  "예: 3",
                )}
              </div>
              <Button onClick={createWrittenRows} variant="outline" className="mt-4 h-10 w-full">
                서술형 문항 만들기
              </Button>
            </div>

            <p className="mt-5 border-t border-dashed pt-4 text-xs leading-relaxed text-muted-foreground">
              선다형만 보면 선다형 총점을 100점으로, 서술형을 함께 보면 두 총점의 합이 100점이 되도록 입력하세요.
            </p>
          </aside>

          {/* ── 작업 영역 ── */}
          <main className="min-w-0 space-y-6">
            {questions.length === 0 && writtenQuestions.length === 0 && (
              <section className="sheet flex flex-col items-center px-6 py-14 text-center">
                <div className="mb-5 flex gap-2" aria-hidden>
                  {LEVELS.map((d, i) => (
                    <span key={d} className="omr-bubble" aria-checked={i === 2 ? "true" : "false"}>
                      {d}
                    </span>
                  ))}
                </div>
                <h2 className="font-serif text-xl font-bold">아직 만든 문항이 없습니다</h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                  왼쪽에 선다형 총점과 문항 수를 입력하고 <b className="text-foreground">선다형 문항 만들기</b>를 누르세요.
                  문항마다 A~E 중 난이도 하나를 표시하면 배점을 계산할 수 있습니다.
                </p>
              </section>
            )}

            {/* 총점 현황 */}
            {(questions.length > 0 || writtenQuestions.length > 0) && (
              <section className="sheet overflow-hidden" aria-live="polite">
                <div className="grid grid-cols-3 divide-x">
                  {[
                    { label: "선다형", value: result ? result.totalScore : 0, plan: totalScore, ok: mcBalanced, ready: !!result },
                    { label: "서술형", value: writtenAllocatedTotal, plan: writtenScore, ok: writtenBalanced, ready: true },
                    {
                      label: "지필평가 총점",
                      value: combinedAllocatedTotal,
                      plan: combinedPlannedTotal,
                      ok: !!result && mcBalanced && writtenBalanced,
                      ready: !!result,
                    },
                  ].map((s) => (
                    <div key={s.label} className="px-3 py-4 md:px-5">
                      <div className="text-xs text-muted-foreground md:text-sm">{s.label}</div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span
                          className={`num text-2xl font-bold md:text-[2rem] ${
                            !s.ready ? "text-muted-foreground" : s.ok ? "text-[hsl(var(--ok))]" : "text-[hsl(var(--warn))]"
                          }`}
                        >
                          {s.ready ? formatScore(s.value) : "–"}
                        </span>
                        <span className="num text-sm text-muted-foreground">/ {formatScore(s.plan)}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-3 border-t bg-muted/60 px-4 py-3 md:flex-row md:items-center md:justify-between md:px-5">
                  <p className="text-sm">
                    {!result ? (
                      <>
                        난이도 표시 <b className="num">{markedCount}</b> / {questions.length}문항 — 모두 표시한 뒤 배점을
                        계산하세요.
                      </>
                    ) : mcBalanced ? (
                      <span className="flex items-center gap-1.5 font-medium text-[hsl(var(--ok))]">
                        <Check className="h-4 w-4" aria-hidden />
                        선다형 배점이 총점과 정확히 맞습니다.
                      </span>
                    ) : (
                      <span className="font-medium text-[hsl(var(--warn))]">
                        선다형이 총점보다 <b className="num">{formatScore(Math.abs(result.deficit))}점</b>{" "}
                        {result.deficit > 0 ? "모자랍니다" : "많습니다"}.
                      </span>
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {questions.length > 0 && (
                      <Button onClick={calculateScores} variant={result ? "outline" : "default"} className="h-9">
                        <Calculator className="mr-2 h-4 w-4" aria-hidden />
                        {result ? "다시 계산" : "배점 계산하기"}
                      </Button>
                    )}
                    {result && !mcBalanced && (
                      <Button onClick={autoAdjustTo100} className="h-9">
                        <Sparkles className="mr-2 h-4 w-4" aria-hidden />
                        100점 자동 맞추기
                      </Button>
                    )}
                    {result && (
                      <Button onClick={downloadExcel} variant="outline" className="h-9">
                        <Download className="mr-2 h-4 w-4" aria-hidden />
                        엑셀로 저장
                      </Button>
                    )}
                    <Button onClick={reset} variant="ghost" className="h-9 text-muted-foreground">
                      <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
                      초기화
                    </Button>
                  </div>
                </div>
              </section>
            )}

            {/* 1단계: OMR 답안지 */}
            {questions.length > 0 && (
              <section className="sheet">
                <div className="sheet-head">
                  <h2 className="sheet-title">
                    <span className="step-no">1</span>
                    선다형 난이도 표시
                  </h2>
                  <p className="text-xs text-muted-foreground md:text-sm">
                    A 상 · B 중상 · C 중 · D 중하 · E 하
                  </p>
                </div>
                <div className="px-4 pb-5 pt-2 md:px-6">
                  <div className="omr-grid">
                    {questions.map((q) => (
                      <div key={q.id} className="omr-row">
                        <div className="omr-no num">{q.id}</div>
                        <div className="omr-bubbles" role="radiogroup" aria-label={`${q.id}번 난이도`}>
                          {LEVELS.map((d) => (
                            <button
                              key={d}
                              type="button"
                              role="radio"
                              aria-checked={q.difficulty === d}
                              aria-label={`${d} (${diffLabel(d)})`}
                              className="omr-bubble"
                              onClick={() => updateDifficulty(q.id, d)}
                            >
                              {d}
                            </button>
                          ))}
                        </div>
                        {result ? (
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.1"
                            value={q.score}
                            onChange={(e) => updateQuestionScore(q.id, e.target.value)}
                            className="omr-score"
                            data-integer={isIntegerScore(q.score)}
                            aria-label={`${q.id}번 배점`}
                            title={isIntegerScore(q.score) ? "정수 배점입니다. 소수 배점으로 바꿔 주세요." : undefined}
                          />
                        ) : (
                          <span className="num text-right text-sm text-muted-foreground">
                            {q.score > 0 ? formatScore(q.score) : "–"}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  {integerItems.length > 0 && (
                    <p className="mt-3 text-sm font-medium text-[hsl(var(--warn))]">
                      정수 배점이 있습니다: {integerItems.join(", ")}번. 변별을 위해 소수 배점으로 바꿔 주세요.
                    </p>
                  )}
                </div>
              </section>
            )}

            {/* 난이도별 기준 점수 */}
            {result && (
              <section className="sheet">
                <div className="sheet-head">
                  <h2 className="sheet-title">난이도별 기준 점수</h2>
                  <p className="text-xs text-muted-foreground md:text-sm">
                    난이도별 점수 차이 {formatScore(scoreDiff)}점 기준
                  </p>
                </div>
                <div className="p-4 md:p-6">
                  <div className="ladder">
                    {LEVELS.map((d) => {
                      const count = result.difficultyCounts[d] ?? 0;
                      return (
                        <div key={d} className={`ladder-cell ${count === 0 ? "opacity-40" : ""}`}>
                          <span className="text-xs text-muted-foreground">
                            {d} {diffLabel(d)}
                          </span>
                          <span className="num text-xl font-bold md:text-2xl">
                            {count === 0 ? "–" : formatScore(result.baseScores[d])}
                          </span>
                          <span className="num text-xs text-muted-foreground">
                            {count}문항 · {result.difficultyPercentages[d]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* 2단계: 서술형 */}
            {writtenQuestions.length > 0 && (
              <section className="sheet">
                <div className="sheet-head">
                  <h2 className="sheet-title">
                    <span className="step-no">2</span>
                    서술형 배점과 부분점수
                  </h2>
                  <p className="text-xs text-muted-foreground md:text-sm">배점과 부분점수는 직접 고칠 수 있습니다</p>
                </div>
                <div className="overflow-x-auto px-4 pb-5 pt-2 md:px-6">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">문항</th>
                        <th className="py-2 pr-3 font-medium">배점</th>
                        <th className="py-2 font-medium">부분점수</th>
                      </tr>
                    </thead>
                    <tbody>
                      {writtenQuestions.map((w) => (
                        <tr key={w.id} style={{ borderTop: "1px solid hsl(var(--omr-line))" }}>
                          <td className="py-2 pr-3">
                            <span className="omr-no num inline-flex w-auto px-2">서술 {w.id}</span>
                          </td>
                          <td className="py-2 pr-3">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.5"
                              value={w.maxScore}
                              onChange={(e) => updateWrittenMaxScore(w.id, e.target.value)}
                              className="omr-score w-24"
                              aria-label={`서술형 ${w.id}번 배점`}
                            />
                          </td>
                          <td className="py-2">
                            <Input
                              type="text"
                              placeholder="예: 3, 2, 1"
                              value={w.partialScores}
                              onChange={(e) => updateWrittenPartialScores(w.id, e.target.value)}
                              className="h-8"
                              aria-label={`서술형 ${w.id}번 부분점수`}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <details className="sheet group px-5 py-4 md:px-6">
              <summary className="cursor-pointer list-none font-serif text-base font-bold">
                <span className="mr-1 inline-block text-primary transition-transform group-open:rotate-90">›</span>
                사용 방법
              </summary>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>선다형 총점·문항 수·난이도별 점수 차이를 입력하고 선다형 문항을 만듭니다.</li>
                <li>문항마다 A~E 중 난이도 하나를 표시합니다. 비율로 만들었다면 이미 표시되어 있습니다.</li>
                <li>배점 계산하기를 누르고, 총점과 차이가 나면 100점 자동 맞추기를 누릅니다.</li>
                <li>서술형이 있으면 서술형 문항을 만들고 배점과 부분점수(예: 3, 2, 1)를 정리합니다.</li>
                <li>지필평가 총점이 초록색이면 완성입니다. 엑셀로 저장해 보관하세요.</li>
              </ol>
            </details>
          </main>
        </div>

        <footer className="mt-10 text-center text-xs text-muted-foreground">© 2025 대전이문고등학교 Jennifer Hwang</footer>
      </div>
    </div>
  );
};

export default Index;
