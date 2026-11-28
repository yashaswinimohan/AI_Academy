export interface CodingTestCase {
    id: string;
    name: string;
    stdin: string;
    expectedOutput: string;
    hidden: boolean;
}

export interface CodingAssessment {
    language: "python";
    instructions: string;
    starterCode: string;
    totalScore: number;
    passingScore: number;
    testCases: CodingTestCase[];
    testCount?: number;
    revision?: string;
}

export interface CodingResult {
    revision: string;
    mode: "practice" | "submission";
    score: number;
    totalScore: number;
    passed: boolean;
    passedCount: number;
    testCount: number;
    sourceCode?: string;
    results: { id: string; hidden: boolean; passed: boolean; stdin?: string; expectedOutput?: string; stdout?: string; error?: string }[];
}

export const exampleCodingAssessment: CodingAssessment = {
    language: "python",
    instructions: "Read two integers from standard input: completed lessons and total lessons, one per line. Print the completion percentage. If the total is zero, print 0.0. Do not print input prompts or extra labels.",
    starterCode: "def completion_percentage(completed, total):\n    # TODO: return the percentage; handle total == 0\n    pass\n\ncompleted = int(input())\ntotal = int(input())\nprint(completion_percentage(completed, total))\n",
    totalScore: 100,
    passingScore: 100,
    testCases: [
        { id: "test-1", name: "Test 1", stdin: "6\n8", expectedOutput: "75.0", hidden: false },
        { id: "test-2", name: "Test 2", stdin: "2\n8", expectedOutput: "25.0", hidden: false },
        { id: "test-3", name: "Test 3", stdin: "0\n0", expectedOutput: "0.0", hidden: true }
    ]
};
