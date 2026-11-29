import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Calculator, RefreshCw, Sparkles, Download, Percent } from "lucide-react";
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
      toast.success("완벽한 배점입니다! 선다형 부족값이 0입니다.");
    } else {
      toast.info("선다형 부족값을 확인하고 난이도를 조정해주세요");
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

  return (
    <div className="min-h-screen py-4 md:py-8 px-2 md:px-4 bg-gradient-to-br from-background via-background to-primary/5">
      <div className="max-w-6xl mx-auto space-y-4 md:space-y-6">
        <div className="text-center space-y-2 animate-fade-in px-2">
          <h1 className="text-2xl md:text-4xl font-bold bg-gradient-to-r from-primary via-primary to-secondary bg-clip-text text-transparent">
            지필평가 배점 계산기
          </h1>
          <p className="text-muted-foreground text-sm md:text-base">
            문항 수와 난이도에 따라 배점을 자동으로 계산해 줍니다. :D
          </p>
        </div>

        <Card className="border-primary/20 shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calculator className="w-5 h-5 text-primary" />
              기본 설정
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="space-y-2">
                <Label htmlFor="totalScore">선다형 총점</Label>
                <Input
                  id="totalScore"
                  type="number"
                  value={totalScoreInput}
                  onChange={(e) => {
                    const v = e.target.value;
                    setTotalScoreInput(v);
                    setTotalScore(v === "" ? 0 : Number(v) || 0);
                  }}
                  placeholder="예: 100"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="questionCount">선다형 문항 수</Label>
                <Input
                  id="questionCount"
                  type="number"
                  value={questionCountInput}
                  onChange={(e) => {
                    const v = e.target.value;
                    setQuestionCountInput(v);
                    setQuestionCount(v === "" ? 0 : Number(v) || 0);
                  }}
                  placeholder="예: 20"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="scoreDiff">난이도별 점수 차이</Label>
                <Input
                  id="scoreDiff"
                  type="number"
                  step="0.1"
                  value={scoreDiffInput}
                  onChange={(e) => {
                    const v = e.target.value;
                    setScoreDiffInput(v);
                    setScoreDiff(v === "" ? 0 : Number(v) || 0);
                  }}
                  placeholder="예: 0.2"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="writtenScore">서술형 총점</Label>
                <Input
                  id="writtenScore"
                  type="number"
                  value={writtenScoreInput}
                  onChange={(e) => {
                    const v = e.target.value;
                    setWrittenScoreInput(v);
                    setWrittenScore(v === "" ? 0 : Number(v) || 0);
                  }}
                  placeholder="예: 0"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="writtenQuestionCount">서술형 문항 수</Label>
                <Input
                  id="writtenQuestionCount"
                  type="number"
                  value={writtenQuestionCountInput}
                  onChange={(e) => {
                    const v = e.target.value;
                    setWrittenQuestionCountInput(v);
                    setWrittenQuestionCount(v === "" ? 0 : Number(v) || 0);
                  }}
                  placeholder="예: 0"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mt-4 items-end">
              <div className="space-y-2">
                <Label htmlFor="maxScore">문항 최대 배점 (선택)</Label>
                <Input
                  id="maxScore"
                  type="number"
                  step="0.1"
                  value={maxScoreInput}
                  onChange={(e) => {
                    const v = e.target.value;
                    setMaxScoreInput(v);
                    setMaxScore(v === "" ? 0 : Number(v) || 0);
                  }}
                  placeholder="예: 6 (미입력시 제한 없음)"
                />
              </div>
              <div className="md:col-span-4 mb-2">
                <p className="text-sm font-semibold text-destructive">
                  ⚠ 100점 보정 시 최대 배점을 넘지 않도록 난이도 간격이 자동으로 좁아질 수 있습니다.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 mt-6 p-3 bg-accent/30 rounded-lg">
              <Switch id="ratio-mode" checked={useRatioMode} onCheckedChange={setUseRatioMode} />
              <Label htmlFor="ratio-mode" className="cursor-pointer">
                <span className="flex items-center gap-2">
                  <Percent className="w-4 h-4" />
                  비율로 입력하기
                </span>
              </Label>
            </div>

            {useRatioMode && (
              <div className="mt-4 p-4 bg-accent/20 rounded-lg space-y-3">
                <p className="text-sm text-muted-foreground">각 난이도별 비율을 입력하세요 (합계: 100%)</p>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {(["A", "B", "C", "D", "E"] as Difficulty[]).map((difficulty) => (
                    <div key={difficulty} className="space-y-2">
                      <Label htmlFor={`ratio-${difficulty}`}>{difficulty} (%)</Label>
                      <Input
                        id={`ratio-${difficulty}`}
                        type="number"
                        step="0.1"
                        value={ratioInputs[difficulty]}
                        onChange={(e) => {
                          const v = e.target.value;
                          setRatioInputs((prev) => ({ ...prev, [difficulty]: v }));
                          setRatios((prev) => ({ ...prev, [difficulty]: v === "" ? 0 : Number(v) || 0 }));
                        }}
                        placeholder="20"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">비율 합계:</span>
                  <span
                    className={`font-semibold ${Math.abs(Object.values(ratios).reduce((sum, r) => sum + r, 0) - 100) < 0.01 ? "text-green-600" : "text-destructive"}`}
                  >
                    {Object.values(ratios)
                      .reduce((sum, r) => sum + r, 0)
                      .toFixed(1)}
                    %
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row flex-wrap gap-2 mt-6">
              {useRatioMode ? (
                <Button onClick={createRowsByRatio} className="w-full sm:w-auto">
                  <Percent className="w-4 h-4 mr-2" />
                  비율로 선다형 문항 생성하기
                </Button>
              ) : (
                <>
                  <Button onClick={createRows} className="w-full sm:w-auto">
                    선다형 문항 행 만들기
                  </Button>
                  <Button onClick={autoFillDifficulty} variant="secondary" className="w-full sm:w-auto">
                    <Sparkles className="w-4 h-4 mr-2" />
                    선다형 난이도 예시 자동 채우기
                  </Button>
                </>
              )}
              <Button onClick={createWrittenRows} variant="outline" className="w-full sm:w-auto">
                서술형 배점 + 부분점수 입력
              </Button>
            </div>
          </CardContent>
        </Card>

        {questions.length > 0 && (
          <Card className="border-primary/20 shadow-lg">
            <CardHeader>
              <CardTitle>1단계: 선다형 문항 난이도 선택</CardTitle>
              <CardDescription>난이도: A / B / C / D / E</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b-2 border-primary/20">
                      <th className="p-3 text-left font-semibold">문항</th>
                      <th className="p-3 text-left font-semibold">난이도</th>
                      <th className="p-3 text-left font-semibold">배점</th>
                    </tr>
                  </thead>
                  <tbody>
                    {questions.map((q) => (
                      <tr key={q.id} className="border-b border-border hover:bg-accent/50 transition-colors">
                        <td className="p-3 font-medium">{q.id}번</td>
                        <td className="p-3">
                          <Select
                            value={q.difficulty}
                            onValueChange={(value) => updateDifficulty(q.id, value as Difficulty)}
                          >
                            <SelectTrigger className="w-32">
                              <SelectValue placeholder="선택" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="A">A</SelectItem>
                              <SelectItem value="B">B</SelectItem>
                              <SelectItem value="C">C</SelectItem>
                              <SelectItem value="D">D</SelectItem>
                              <SelectItem value="E">E</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="p-3">
                          {result ? (
                            <Input
                              type="number"
                              step="0.1"
                              value={q.score}
                              onChange={(e) => updateQuestionScore(q.id, e.target.value)}
                              className="w-24 font-mono"
                            />
                          ) : (
                            <span className="font-mono">{q.score > 0 ? formatScore(q.score) : "-"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-col sm:flex-row flex-wrap gap-2 mt-6">
                <Button onClick={calculateScores} size="lg" className="w-full sm:w-auto">
                  <Calculator className="w-4 h-4 mr-2" />
                  선다형 배점 계산하기
                </Button>
                {result && Math.abs(result.deficit) >= 0.01 && (
                  <Button
                    onClick={autoAdjustTo100}
                    variant="default"
                    size="lg"
                    className="w-full sm:w-auto bg-gradient-to-r from-primary to-secondary"
                  >
                    <Sparkles className="w-4 h-4 mr-2" />
                    100점 자동 맞추기
                  </Button>
                )}
                <Button onClick={reset} variant="outline" size="lg" className="w-full sm:w-auto">
                  <RefreshCw className="w-4 h-4 mr-2" />
                  입력 초기화
                </Button>
                {result && (
                  <Button onClick={downloadExcel} variant="secondary" size="lg" className="w-full sm:w-auto">
                    <Download className="w-4 h-4 mr-2" />
                    엑셀로 다운로드
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {writtenQuestions.length > 0 && (
          <Card className="border-secondary/20 shadow-lg">
            <CardHeader>
              <CardTitle>2단계: 서술형 문항 배점 및 부분점수 입력</CardTitle>
              <CardDescription>
                서술형 총점과 문항 수를 기준으로 기본 배점이 만들어지며, 각 문항의 배점과 부분점수를 자유롭게 수정할 수
                있습니다.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b-2 border-secondary/20">
                      <th className="p-3 text-left font-semibold">문항</th>
                      <th className="p-3 text-left font-semibold">배점 (최대 점수)</th>
                      <th className="p-3 text-left font-semibold">부분점수 (예: 3,2,1)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {writtenQuestions.map((w) => (
                      <tr key={w.id} className="border-b border-border hover:bg-accent/50 transition-colors">
                        <td className="p-3 font-medium">서술형 {w.id}번</td>
                        <td className="p-3">
                          <Input
                            type="number"
                            step="0.5"
                            value={w.maxScore}
                            onChange={(e) => updateWrittenMaxScore(w.id, e.target.value)}
                            className="w-24"
                          />
                        </td>
                        <td className="p-3">
                          <Input
                            type="text"
                            placeholder="예: 3,2,1"
                            value={w.partialScores}
                            onChange={(e) => updateWrittenPartialScores(w.id, e.target.value)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {result && (
          <div className="space-y-4 md:space-y-6">
            <Card className="border-secondary/20 shadow-lg">
              <CardHeader>
                <CardTitle>3단계: 배점 결과 확인</CardTitle>
                <CardDescription>
                  선다형과 서술형 배점 구성이 지필평가 총점 100점에 맞게 설계되었는지 확인합니다.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 md:space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4 p-3 md:p-4 bg-accent/30 rounded-lg">
                  <div>
                    <div className="text-xs md:text-sm text-muted-foreground">선다형 문항 수</div>
                    <div className="text-xl md:text-2xl font-bold">{questions.length}</div>
                  </div>
                  <div>
                    <div className="text-xs md:text-sm text-muted-foreground">선다형 배점 합계 (계산값)</div>
                    <div className="text-xl md:text-2xl font-bold">{formatScore(result.totalScore)}</div>
                  </div>
                  <div>
                    <div className="text-xs md:text-sm text-muted-foreground">선다형 부족값 (선다형 총점 - 합계)</div>
                    <div
                      className={`text-xl md:text-2xl font-bold ${
                        Math.abs(result.deficit) < 0.01
                          ? "text-green-600 dark:text-green-400"
                          : "text-orange-600 dark:text-orange-400"
                      }`}
                    >
                      {formatScore(result.deficit)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                  <div className="space-y-1">
                    <div className="text-sm text-muted-foreground">서술형 총점 (계획)</div>
                    <div className="text-2xl font-bold">{formatScore(writtenScore)}</div>
                    <div className="text-sm text-muted-foreground mt-2">서술형 배점 합계 (계산값)</div>
                    <div className="text-xl font-bold">{formatScore(writtenAllocatedTotal)}</div>
                    <div className="text-sm text-muted-foreground mt-1">
                      서술형 부족값 (서술형 총점 - 합계):{" "}
                      <span
                        className={
                          Math.abs(writtenDeficit) < 0.01
                            ? "text-green-600 dark:text-green-400 font-semibold"
                            : "text-orange-600 dark:text-orange-400 font-semibold"
                        }
                      >
                        {formatScore(writtenDeficit)}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">서술형 문항 수: {writtenQuestionCount}문항</div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm text-muted-foreground">지필평가 총점 (선다형 + 서술형)</div>
                    <div className="text-2xl font-bold">{formatScore(combinedAllocatedTotal)}</div>
                    <div className="text-xs text-muted-foreground mt-1">
                      계획 총점: {formatScore(combinedPlannedTotal)} (선다형 총점 + 서술형 총점)
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="font-semibold mb-2 md:mb-3 text-base md:text-lg">선다형 난이도별 기준 점수</h3>
                  <p className="text-xs md:text-sm text-muted-foreground mb-2 md:mb-3">
                    C 수준을 기준으로 A·B·D·E 점수를 난이도별 점수 차이만큼 ± 적용합니다.
                  </p>
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-2 md:gap-3">
                    {Object.entries(result.baseScores).map(([difficulty, score]) => (
                      <div
                        key={difficulty}
                        className="p-3 bg-gradient-to-br from-primary/10 to-secondary/10 rounded-lg border border-primary/20"
                      >
                        <div className="text-sm font-medium text-muted-foreground">{difficulty}</div>
                        <div className="text-xl font-bold">{formatScore(score)}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="font-semibold mb-2 md:mb-3 text-base md:text-lg">선다형 난이도별 개수 및 비율</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b-2 border-secondary/20">
                          <th className="p-3 text-left font-semibold">난이도</th>
                          <th className="p-3 text-left font-semibold">문항 수</th>
                          <th className="p-3 text-left font-semibold">비율</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(result.difficultyCounts).map(([difficulty, count]) => (
                          <tr key={difficulty} className="border-b border-border">
                            <td className="p-3 font-medium">{difficulty}</td>
                            <td className="p-3">{count}</td>
                            <td className="p-3 font-mono">{result.difficultyPercentages[difficulty]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-gradient-to-br from-primary/5 to-secondary/5 border-primary/20 shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-secondary" />
                  활용 팁
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>
                  1. 선다형 총점 · 난이도별 점수 차이를 입력하고, 각 문항의 난이도를 지정한 뒤 "선다형 배점 계산하기"를
                  누릅니다.
                </p>
                <p>
                  2. 선다형 부족값이 0이 되도록 일부 문항의 난이도를 상향/하향 조정하면, 엑셀과 같은 방식으로 선다형
                  배점을 완성할 수 있습니다.
                </p>
                <p>
                  3. 서술형 총점과 서술형 문항 수를 입력한 뒤 "서술형 배점 + 부분점수 입력" 버튼을 누르면, 서술형 문항별
                  배점을 자동으로 생성하고 자유롭게 수정할 수 있습니다.
                </p>
                <p>
                  4. 각 서술형 문항 옆 부분점수 입력란에 예: 3,2,1 형태로 부분점수를 기록하면, 채점 기준 정리에 도움이
                  됩니다.
                </p>
                <p>
                  5. 선다형으로만 평가한다면 선다형 총점을 100점으로, 서술형을 포함한다면 선다형 + 서술형 총점이 100점이
                  되도록 설계해 주세요.
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        <div className="text-center text-xs text-muted-foreground mt-10 pb-4">© 2025 대전이문고 Jennifer Hwang</div>
      </div>
    </div>
  );
};

export default Index;
