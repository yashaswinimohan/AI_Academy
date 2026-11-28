"use client";
import { useEffect, useState, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, Code2, FileText, Link as LinkIcon, Menu, X, CheckCircle, PlayCircle, Lock, Upload, Loader2, Trophy } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { auth, storage } from "@/lib/firebase";
import { CertificateCard } from "@/components/gamification/CertificateCard";
import { useToast } from "@/components/ui/use-toast";
import CodingAssessment from "@/components/courses/CodingAssessment";
import type { CodingAssessment as CodingDefinition } from "@/types/coding-assessment";

interface ChapterResource {
    id: string;
    type: 'pdf' | 'url';
    title: string;
    url: string;
}

export interface ChapterAssessment {
    instructions: string;
    totalScore: number;
    passingScore: number;
    resources: ChapterResource[];
}

interface ChapterContent {
    codingAssessment?: CodingDefinition;
    editorData: any;
    resources: ChapterResource[];
    mcqSection?: {
        questions: MCQ[];
        passingScore: number;
    };
    assessmentSection?: ChapterAssessment;
}

interface MCQ {
    id: string;
    question: string;
    options: string[];
    correctAnswers: number[]; // Indices of correct options
    type: 'single' | 'multiple';
}

interface Chapter {
    id: string;
    title: string;
    content: ChapterContent;
}

interface Module {
    id: string;
    title: string;
    chapters: Chapter[];
}

interface Course {
    id: string;
    title: string;
    modules: Module[];
}

export default function LearnPage() {
    const params = useParams();
    const router = useRouter();
    const courseId = params.id as string;
    const { toast } = useToast();

    const { user } = useAuth(); // Import useAuth
    const [completedChapters, setCompletedChapters] = useState<string[]>([]);
    const [completedQuizzes, setCompletedQuizzes] = useState<string[]>([]);
    const [allQuizAnswers, setAllQuizAnswers] = useState<Record<string, any>>({});
    const [progress, setProgress] = useState(0);

    const [course, setCourse] = useState<Course | null>(null);
    const [loading, setLoading] = useState(true);
    const [activeModuleId, setActiveModuleId] = useState<string | null>(null);
    const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
    const [sidebarOpen, setSidebarOpen] = useState(true);

    // MCQ State
    const [quizAnswers, setQuizAnswers] = useState<Record<string, number[]>>({});
    const [quizScore, setQuizScore] = useState<number | null>(null);
    const [quizPassed, setQuizPassed] = useState(false);
    const [showQuizResult, setShowQuizResult] = useState(false);
    const [isQuizStarted, setIsQuizStarted] = useState(false);

    // Assessment State
    const [assessmentText, setAssessmentText] = useState("");
    const [assessmentFile, setAssessmentFile] = useState<File | null>(null);
    const [assessmentSubmitting, setAssessmentSubmitting] = useState(false);
    const [currentSubmission, setCurrentSubmission] = useState<any>(null);
    const [codingPassedChapter, setCodingPassedChapter] = useState<string | null>(null);

    const editorInstanceRef = useRef<any>(null);

    const activeModule = course?.modules?.find(m => m.id === activeModuleId);
    const activeChapter = activeModule?.chapters?.find(c => c.id === activeChapterId);
    const codingRequired = Boolean(activeChapter?.content?.codingAssessment);
    const codingPassed = !codingRequired || codingPassedChapter === activeChapterId;

    useEffect(() => {
        const fetchCourse = async () => {
            if (!courseId) return;
            try {
                const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/courses/${courseId}`);
                if (res.ok) {
                    const data = await res.json();
                    setCourse(data);
                    // Set initial active chapter if available
                    if (data.modules && data.modules.length > 0) {
                        const requestedChapterId = new URLSearchParams(window.location.search).get('chapterId');
                        const firstModule = data.modules.find((module: Module) => module.chapters?.some(chapter => chapter.id === requestedChapterId)) || data.modules[0];
                        setActiveModuleId(firstModule.id);
                        if (firstModule.chapters && firstModule.chapters.length > 0) {
                            setActiveChapterId(firstModule.chapters.find((chapter: Chapter) => chapter.id === requestedChapterId)?.id || firstModule.chapters[0].id);
                        }
                    }
                } else {
                    console.error("Failed to fetch course");
                }
            } catch (error) {
                console.error("Error:", error);
            } finally {
                setLoading(false);
            }
        };
        fetchCourse();
    }, [courseId]);

    // Fetch submission if Assessment Section exists
    useEffect(() => {
        const checkSubmission = async () => {
            if (!activeChapterId || !course || !user) return;
            const chapter = course.modules.flatMap(m => m.chapters).find(c => c.id === activeChapterId);
            if (chapter?.content?.assessmentSection) {
                try {
                    const token = await auth.currentUser?.getIdToken();
                    const timestamp = Date.now();
                    console.log(`[Submission] Checking for chapter ${activeChapterId} at ${timestamp}`);
                    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/submissions/chapter/${activeChapterId}?t=${timestamp}`, {
                        headers: { Authorization: `Bearer ${token}` },
                        cache: 'no-store'
                    });
                    if (res.ok) {
                        const data = await res.json();
                        setCurrentSubmission(data);
                        if (data) {
                            setAssessmentText(data.textResponse || "");
                        }
                    } else {
                        setCurrentSubmission(null);
                        setAssessmentText("");
                    }
                } catch (e) {
                    console.error("Failed to check submission", e);
                }
            } else {
                setCurrentSubmission(null);
                setAssessmentText("");
                setAssessmentFile(null);
            }
        };
        checkSubmission();
    }, [activeChapterId, course, user]);

    // Fetch Enrollment Data
    useEffect(() => {
        const fetchEnrollment = async () => {
            if (!courseId || !user) return;
            try {
                const token = await auth.currentUser?.getIdToken();
                console.log("Fetching from:", `${process.env.NEXT_PUBLIC_API_URL}/api/enrollments/${courseId}`);
                const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/enrollments/${courseId}?autoEnroll=true`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                if (res.ok) {
                    const data = await res.json();
                    setCompletedChapters(data.completedChapters || []);
                    setCompletedQuizzes(data.completedQuizzes || []);
                    setAllQuizAnswers(data.quizAnswers || {});
                    // setProgress(data.progress || 0); // Optionally use backend progress
                }
            } catch (error) {
                console.error("Failed to fetch enrollment:", error);
            }
        };
        fetchEnrollment();
    }, [courseId, user]);

    // Calculate Progress
    useEffect(() => {
        if (!course || !course.modules) return;
        const totalChapters = course.modules.reduce((acc, m) => acc + (m.chapters?.length || 0), 0);
        if (totalChapters === 0) setProgress(0);
        else setProgress(Math.round((completedChapters.length / totalChapters) * 100));
    }, [completedChapters, course]);

    const markAsComplete = async () => {
        if (!activeChapterId || !user) return;
        if (!codingPassed) return;
        if (completedChapters.includes(activeChapterId)) return;

        const newCompleted = [...completedChapters, activeChapterId];
        setCompletedChapters(newCompleted); // Optimistic update

        try {
            const token = await auth.currentUser?.getIdToken();
            await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/enrollments/${courseId}/progress`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                    chapterId: activeChapterId,
                    isCompleted: true
                })
            });
        } catch (error) {
            console.error("Failed to update progress:", error);
            // Revert on error
            setCompletedChapters(completedChapters);
        }
    };

    const markQuizAsComplete = async (answers?: any) => {
        if (!activeChapterId || !user) return;
        
        // Optimistically update
        const newQuizzes = completedQuizzes.includes(activeChapterId) ? completedQuizzes : [...completedQuizzes, activeChapterId];
        setCompletedQuizzes(newQuizzes);
        if (answers) {
            setAllQuizAnswers(prev => ({ ...prev, [activeChapterId]: answers }));
        }

        try {
            const token = await auth.currentUser?.getIdToken();
            await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/enrollments/${courseId}/progress`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                    quizId: activeChapterId,
                    isCompleted: true,
                    quizAnswers: answers
                })
            });
        } catch (error) {
            console.error("Failed to update quiz progress:", error);
        }
    };

    // Quiz Handlers
    const handleOptionSelect = (questionId: string, optionIndex: number, type: 'single' | 'multiple') => {
        setQuizAnswers(prev => {
            const currentAnswers = prev[questionId] || [];
            if (type === 'single') {
                return { ...prev, [questionId]: [optionIndex] };
            } else {
                const newAnswers = currentAnswers.includes(optionIndex)
                    ? currentAnswers.filter(i => i !== optionIndex)
                    : [...currentAnswers, optionIndex];
                return { ...prev, [questionId]: newAnswers };
            }
        });
    };

    const handleQuizSubmit = async () => {
        if (!course || !activeModuleId || !activeChapterId) return;

        const activeModule = course.modules.find(m => m.id === activeModuleId);
        const activeChapter = activeModule?.chapters.find(c => c.id === activeChapterId);

        if (!activeChapter?.content?.mcqSection) return;

        const { questions, passingScore } = activeChapter.content.mcqSection;
        let correctCount = 0;

        questions.forEach(q => {
            const userAnswers = quizAnswers[q.id] || [];
            // Sort arrays to compare
            const userSorted = [...userAnswers].sort();
            const correctSorted = [...q.correctAnswers].sort();

            if (JSON.stringify(userSorted) === JSON.stringify(correctSorted)) {
                correctCount++;
            }
        });

        const scorePercentage = Math.round((correctCount / questions.length) * 100);
        setQuizScore(scorePercentage);
        const passed = scorePercentage >= passingScore;
        setQuizPassed(passed);
        setShowQuizResult(true);

        if (passed) {
            await markQuizAsComplete(quizAnswers);
        }

        const passingScoreAssessment = activeChapter.content?.assessmentSection?.passingScore || 70;
        const hasUnpassedAssessment = activeChapter.content?.assessmentSection && (!currentSubmission || !currentSubmission.graded || currentSubmission.score < passingScoreAssessment);

        if (passed && codingPassed && !completedChapters.includes(activeChapterId) && !hasUnpassedAssessment) {
            await markAsComplete(); // Mark as complete
        }
    };

    const resetQuiz = () => {
        setQuizAnswers({});
        setQuizScore(null);
        setQuizPassed(false);
        setShowQuizResult(false);
        setIsQuizStarted(false);
    };

    const handleAssessmentSubmit = async () => {
        if (!activeChapterId || !courseId || !user) return;
        setAssessmentSubmitting(true);
        try {
            let fileUrl = "";
            if (assessmentFile) {
                const { ref, uploadBytes, getDownloadURL } = await import("firebase/storage");
                const storageRef = ref(storage, `submissions/${user.uid}-${Date.now()}-${assessmentFile.name}`);
                await uploadBytes(storageRef, assessmentFile);
                fileUrl = await getDownloadURL(storageRef);
            }

            const token = await auth.currentUser?.getIdToken();
            const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/submissions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                    courseId,
                    chapterId: activeChapterId,
                    textResponse: assessmentText,
                    fileUrl
                })
            });

            if (res.ok) {
                const data = await res.json();
                setCurrentSubmission({id: data.id, ...data});
                alert("Assessment submitted successfully!");
            }
        } catch (e) {
            console.error("Submission failed", e);
            alert("Failed to submit assessment.");
        } finally {
            setAssessmentSubmitting(false);
        }
    };

    const getNextChapter = () => {
        if (!course || !activeModuleId || !activeChapterId) return null;

        const moduleIndex = course.modules.findIndex(m => m.id === activeModuleId);
        if (moduleIndex === -1) return null;

        const currentModule = course.modules[moduleIndex];
        const chapterIndex = currentModule.chapters.findIndex(c => c.id === activeChapterId);
        if (chapterIndex === -1) return null;

        // Check if there is a next chapter in the current module
        if (chapterIndex < currentModule.chapters.length - 1) {
            return {
                moduleId: currentModule.id,
                chapterId: currentModule.chapters[chapterIndex + 1].id,
                title: currentModule.chapters[chapterIndex + 1].title
            };
        }

        // Check if there is a next module
        if (moduleIndex < course.modules.length - 1) {
            const nextModule = course.modules[moduleIndex + 1];
            if (nextModule.chapters.length > 0) {
                return {
                    moduleId: nextModule.id,
                    chapterId: nextModule.chapters[0].id,
                    title: nextModule.chapters[0].title
                };
            }
        }

        return null; // No next chapter
    };

    const nextChapter = getNextChapter();

    const handleNext = async () => {
        if (!codingPassed) return;
        if (!completedChapters.includes(activeChapterId!)) {
            await markAsComplete();
        }
        if (nextChapter) {
            setActiveModuleId(nextChapter.moduleId);
            setActiveChapterId(nextChapter.chapterId);
            window.scrollTo(0, 0);
        }
    };

    const handleFinishCourseClick = async () => {
        if (!codingPassed) return;
        if (!completedChapters.includes(activeChapterId!)) {
            await markAsComplete();
        }
        router.push(`/dashboard/courses/${courseId}/certificate`);
    };

    // Initialize Editor for Reading
    useEffect(() => {
        const activeModule = course?.modules.find(m => m.id === activeModuleId);
        const activeChapter = activeModule?.chapters.find(c => c.id === activeChapterId);

        if (activeChapter && !editorInstanceRef.current) {
            const initEditor = async () => {
                const EditorJS = (await import("@editorjs/editorjs")).default;
                const Header = (await import("@editorjs/header")).default;
                const List = (await import("@editorjs/list")).default;
                const Paragraph = (await import("@editorjs/paragraph")).default;
                const Checklist = (await import("@editorjs/checklist")).default;
                const Table = (await import("@editorjs/table")).default;
                const Marker = (await import("@editorjs/marker")).default;
                const InlineCode = (await import("@editorjs/inline-code")).default;
                const Underline = (await import("@editorjs/underline")).default;
                const AlignmentTuneTool = (await import("editorjs-text-alignment-blocktune")).default;
                const ImageTool = (await import("@editorjs/image")).default;

                if (!editorInstanceRef.current) {
                    const editor = new EditorJS({
                        holder: 'read-only-editor',
                        data: activeChapter.content?.editorData || {},
                        readOnly: true, // IMPORTANT: Read-only mode
                        tools: {
                            paragraph: {
                                class: Paragraph as any,
                                tunes: ['alignment'],
                            },
                            header: {
                                class: Header as any,
                                config: { levels: [1, 2, 3], defaultLevel: 2 },
                                tunes: ['alignment'],
                            },
                            list: {
                                class: List as any,
                                config: { defaultStyle: 'unordered' },
                                tunes: ['alignment'],
                            },
                            checklist: {
                                class: Checklist,
                                tunes: ['alignment'],
                            },
                            table: {
                                class: Table,
                            },
                            marker: Marker,
                            inlineCode: InlineCode,
                            underline: Underline,
                            image: {
                                class: ImageTool,
                                config: {
                                    uploader: {
                                        // Read-only mode doesn't need uploader, but good to have config matching
                                    }
                                },
                                tunes: ['alignment'],
                            },
                            alignment: {
                                class: AlignmentTuneTool,
                                config: {
                                    default: "left",
                                    blocks: { header: 'center', list: 'right', image: 'center' }
                                },
                            }
                        },
                    });
                    editorInstanceRef.current = editor;
                }
            };
            initEditor();
        } else if (activeChapter && editorInstanceRef.current) {
            // Update data if editor exists
            editorInstanceRef.current.isReady.then(() => {
                if (editorInstanceRef.current) { // Check again to be safe
                    editorInstanceRef.current.render(activeChapter.content?.editorData || {});
                }
            });
        }

        return () => {
            // Cleanup is tricky with EditorJS in React strict mode or rapid switching.
            // Usually better to destroy on unmount of the page, but here we might switch chapters.
            // optimizing to reuse instance and render new data is better.
        };

    }, [activeChapterId, course]);


    useEffect(() => {
        resetQuiz();
        if (activeChapterId) {
            if (completedQuizzes.includes(activeChapterId)) {
                setQuizPassed(true);
                setShowQuizResult(true);
                setIsQuizStarted(true);
            }
            if (allQuizAnswers[activeChapterId]) {
                setQuizAnswers(allQuizAnswers[activeChapterId]);
            }
        }
    }, [activeChapterId, completedQuizzes, allQuizAnswers]);

    // Auto-complete chapter if both quiz and assessment are passed
    useEffect(() => {
        if (!activeChapter || !activeChapterId || !user || completedChapters.includes(activeChapterId)) return;

        const quizNeeded = !!activeChapter.content?.mcqSection;
        const assessmentNeeded = !!activeChapter.content?.assessmentSection;

        const quizDone = !quizNeeded || quizPassed || completedQuizzes.includes(activeChapterId);
        const assessmentDone = !assessmentNeeded || !!currentSubmission;

        if (quizDone && assessmentDone && codingPassed) {
            console.log(`[Progress] Auto-completing chapter ${activeChapterId}`);
            markAsComplete();
        }
    }, [activeChapterId, quizPassed, completedQuizzes, currentSubmission, completedChapters, activeChapter, user, codingPassed]);

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-50">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            </div>
        );
    }

    if (!course) return <div className="p-8 text-center text-slate-500">Course not found.</div>;



    return (
        <div className="h-screen flex flex-col overflow-hidden bg-white">
            {/* Top Bar */}
            <header className="h-16 border-b border-slate-200 flex items-center justify-between px-4 bg-white z-10 shrink-0">
                <div className="flex items-center gap-4 flex-1 min-w-0">
                    <Link href={`/dashboard/courses/${courseId}`} className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition">
                        <ChevronLeft size={20} />
                    </Link>
                    <div className="flex flex-col min-w-0">
                        <h1 className="font-bold text-slate-900 truncate max-w-md">{course.title}</h1>
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                            <div className="w-32 h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                                    style={{ width: `${progress}%` }}
                                />
                            </div>
                            <span>{progress}% Complete</span>
                        </div>
                    </div>
                </div>
                <Link
                    href="/dashboard/playground"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mr-2 inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-teal-700 hover:bg-teal-50"
                >
                    <Code2 size={18} aria-hidden="true" />
                    <span className="hidden sm:inline">Code Playground</span>
                    <span className="sr-only sm:hidden">Code Playground</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                </Link>
                <button
                    onClick={() => setSidebarOpen(!sidebarOpen)}
                    className="md:hidden p-2 hover:bg-slate-100 rounded-full text-slate-500"
                >
                    {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
                </button>
            </header>

            <div className="flex-1 flex overflow-hidden">
                {/* Sidebar */}
                <aside className={`
                    w-80 border-r border-slate-200 bg-slate-50 flex-shrink-0 flex flex-col transition-all duration-300 absolute md:relative z-20 h-full
                    ${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0 md:w-0 md:border-none md:overflow-hidden'}
                `}>
                    <div className="p-4 border-b border-slate-200 font-medium text-slate-700 flex justify-between items-center bg-slate-50 sticky top-0">
                        Course Content
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 space-y-6 pb-20">
                        {course.modules?.map((module, mIndex) => {
                            const totalModuleChapters = module.chapters?.length || 0;
                            const completedModuleChapters = module.chapters?.filter(c => completedChapters.includes(c.id)).length || 0;
                            const isModuleComplete = totalModuleChapters > 0 && totalModuleChapters === completedModuleChapters;

                            let isModuleUnlocked = true;
                            for (let i = 0; i < mIndex; i++) {
                                const prevModule = course.modules[i];
                                const chapters = prevModule.chapters || [];
                                const prevTotal = chapters.length;
                                if (prevTotal > 0) {
                                    const prevCompleted = chapters.filter(c => completedChapters.includes(c.id)).length;
                                    if (prevTotal !== prevCompleted) {
                                        isModuleUnlocked = false;
                                        break;
                                    }
                                }
                            }

                            return (
                                <div key={module.id} className={!isModuleUnlocked ? "opacity-60" : ""}>
                                    <div className="flex items-center justify-between mb-3 px-1">
                                        <h3 className="text-sm font-semibold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                            {!isModuleUnlocked && <Lock size={14} className="text-slate-400" />}
                                            Module {mIndex + 1}: {module.title}
                                        </h3>
                                        {isModuleComplete && <CheckCircle size={16} className="text-emerald-500" />}
                                    </div>
                                    <div className="space-y-1">
                                        {module.chapters?.map((chapter, cIndex) => {
                                            const isActive = module.id === activeModuleId && chapter.id === activeChapterId;
                                            const isCompleted = completedChapters.includes(chapter.id);

                                            return (
                                                <button
                                                    key={chapter.id}
                                                    disabled={!isModuleUnlocked}
                                                    onClick={() => {
                                                        setActiveModuleId(module.id);
                                                        setActiveChapterId(chapter.id);
                                                        if (window.innerWidth < 768) setSidebarOpen(false);
                                                    }}
                                                    className={`w-full text-left p-3 rounded-lg text-sm flex items-start gap-3 transition group
                                                        ${!isModuleUnlocked ? 'cursor-not-allowed text-slate-500 bg-transparent' : 
                                                            isActive ? 'bg-blue-50 text-blue-700 font-medium border border-blue-100' : 
                                                                'text-slate-600 hover:bg-slate-100 border border-transparent'}
                                                    `}
                                                >
                                                    <div className="mt-0.5 flex-shrink-0">
                                                        {!isModuleUnlocked ? (
                                                            <Lock size={18} className="text-slate-300" />
                                                        ) : isCompleted ? (
                                                            <CheckCircle size={18} className="text-emerald-500 fill-emerald-50" />
                                                        ) : isActive ? (
                                                            <PlayCircle size={18} className="text-blue-600" />
                                                        ) : (
                                                            <div className="w-[18px] h-[18px] rounded-full border-2 border-slate-300 group-hover:border-slate-400" />
                                                        )}
                                                    </div>
                                                    <span className={isCompleted && !isActive ? "text-slate-500" : ""}>{chapter.title}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </aside>

                {/* Main Content */}
                <main className="flex-1 overflow-y-auto bg-white p-6 md:p-12 relative scroll-smooth">
                    {!sidebarOpen && (
                        <button
                            onClick={() => setSidebarOpen(true)}
                            className="absolute top-4 left-4 p-2 bg-slate-100 rounded-lg text-slate-500 hover:bg-slate-200 hidden md:block z-10"
                            title="Show Sidebar"
                        >
                            <Menu size={20} />
                        </button>
                    )}

                    <div className="max-w-3xl mx-auto pb-20">
                        {activeChapter ? (
                            <div className="animate-in fade-in duration-500">
                                <div className="flex items-center justify-between mb-8">
                                    <h2 className="text-3xl font-bold text-slate-900">{activeChapter.title}</h2>
                                    {activeChapter.content?.mcqSection && (
                                        <div className={`px-4 py-2 rounded-full text-sm font-medium flex items-center gap-2
                                            ${completedChapters.includes(activeChapter.id)
                                                ? 'bg-emerald-100 text-emerald-700'
                                                : 'bg-slate-100 text-slate-500'}
                                        `}>
                                            {completedChapters.includes(activeChapter.id) ? (
                                                <>
                                                    <CheckCircle size={18} />
                                                    Passed
                                                </>
                                            ) : (
                                                <>
                                                    <div className="w-4 h-4 rounded-full border-2 border-slate-300" />
                                                    Pass Quiz to Complete
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div id="read-only-editor" className="prose max-w-none prose-slate prose-lg mb-12"></div>
                                {activeChapter.content?.codingAssessment && user && (
                                    <CodingAssessment key={`${courseId}:${activeChapter.id}:${activeChapter.content.codingAssessment.revision}`} courseId={courseId} chapterId={activeChapter.id}
                                        assessment={activeChapter.content.codingAssessment} onPassed={setCodingPassedChapter} />
                                )}

                                {/* Resources Section */}
                                {activeChapter.content?.resources && activeChapter.content.resources.length > 0 && (
                                    <div className="mt-12 pt-8 border-t border-slate-100">
                                        <h3 className="text-lg font-semibold mb-4 text-slate-900">Resources</h3>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            {activeChapter.content.resources.map(res => (
                                                <a
                                                    key={res.id}
                                                    href={res.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="flex items-center gap-3 p-4 border border-slate-200 rounded-xl hover:border-blue-400 hover:shadow-sm transition group bg-slate-50 hover:bg-white"
                                                >
                                                    <div className={`p-2 rounded-lg ${res.type === 'pdf' ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'}`}>
                                                        {res.type === 'pdf' ? <FileText size={20} /> : <LinkIcon size={20} />}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="font-medium text-slate-900 group-hover:text-blue-700 transition truncate">{res.title}</div>
                                                        <div className="text-xs text-slate-500">
                                                            {res.type === 'pdf' ? 'PDF Document' : 'External Link'}
                                                        </div>
                                                    </div>
                                                </a>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* MCQ Quiz Section */}
                                {activeChapter.content?.mcqSection && (
                                    <div className="mt-16 pt-8 border-t border-slate-200">
                                        <h3 className="text-2xl font-bold mb-6 text-slate-900">Chapter Quiz</h3>

                                        {!isQuizStarted ? (
                                            <div className="bg-slate-50 rounded-xl p-8 text-center border border-slate-200 animate-in fade-in slide-in-from-bottom-2">
                                                <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
                                                    <PlayCircle size={32} />
                                                </div>
                                                <h4 className="text-lg font-bold text-slate-900 mb-2">Ready to test your knowledge?</h4>
                                                <p className="text-slate-500 mb-6">Take this quiz to verify your understanding of the chapter.</p>
                                                <button
                                                    onClick={() => setIsQuizStarted(true)}
                                                    className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium transition shadow-sm hover:shadow-md"
                                                >
                                                    Start Quiz
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="animate-in fade-in slide-in-from-bottom-4">
                                                {showQuizResult && (
                                                    <div className={`p-6 rounded-xl mb-8 border ${quizPassed ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
                                                        <div className="flex items-center justify-between mb-2">
                                                            <h4 className={`text-lg font-bold ${quizPassed ? 'text-green-800' : 'text-red-800'}`}>
                                                                {quizPassed ? 'Quiz Passed!' : 'Quiz Failed'}
                                                            </h4>
                                                            <span className={`text-2xl font-black ${quizPassed ? 'text-green-600' : 'text-red-600'}`}>
                                                                {quizScore}%
                                                            </span>
                                                        </div>
                                                        <p className={`text-sm ${quizPassed ? 'text-green-700' : 'text-red-700'}`}>
                                                            {quizPassed
                                                                ? "Great job! You can now proceed to the next chapter."
                                                                : `You need ${activeChapter.content.mcqSection.passingScore}% to pass. Please try again.`}
                                                        </p>
                                                    </div>
                                                )}

                                                <div className="space-y-8">
                                                    {activeChapter.content.mcqSection.questions.map((q, idx) => (
                                                        <div key={q.id} className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
                                                            <h4 className="text-lg font-medium text-slate-900 mb-4">
                                                                {idx + 1}. {q.question}
                                                            </h4>
                                                            <div className="space-y-3">
                                                                {q.options.map((opt, optIdx) => {
                                                                    const isSelected = (quizAnswers[q.id] || []).includes(optIdx);
                                                                    return (
                                                                        <button
                                                                            key={optIdx}
                                                                            onClick={() => handleOptionSelect(q.id, optIdx, q.type)}
                                                                            disabled={showQuizResult && quizPassed}
                                                                            className={`w-full text-left p-4 rounded-lg border transition flex items-center justify-between
                                                                                ${isSelected
                                                                                    ? 'bg-blue-50 border-blue-500 text-blue-700'
                                                                                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'}
                                                                            `}
                                                                        >
                                                                            <span>{opt}</span>
                                                                            {isSelected && <CheckCircle size={18} className="text-blue-600" />}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>

                                                {!quizPassed && (
                                                    <div className="mt-8 flex justify-end">
                                                        <button
                                                            onClick={showQuizResult ? resetQuiz : handleQuizSubmit}
                                                            className="px-8 py-3 bg-slate-900 text-white rounded-lg hover:bg-slate-800 font-medium transition shadow-lg hover:shadow-xl"
                                                        >
                                                            {showQuizResult ? "Retry Quiz" : "Submit Quiz"}
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Take-Home Assessment Section */}
                                {activeChapter.content?.assessmentSection && (
                                    <div className="mt-16 pt-8 border-t border-slate-200">
                                        <h3 className="text-2xl font-bold mb-6 text-slate-900">Take-Home Assessment</h3>
                                        
                                        <div className="bg-purple-50 rounded-xl p-8 border border-purple-100 mb-8">
                                            <h4 className="font-semibold text-purple-900 mb-2">Instructions</h4>
                                            <p className="text-purple-800 whitespace-pre-wrap">{activeChapter.content.assessmentSection.instructions}</p>
                                            
                                            {activeChapter.content.assessmentSection.resources && activeChapter.content.assessmentSection.resources.length > 0 && (
                                                <div className="mt-6">
                                                    <h5 className="font-medium text-purple-900 mb-3 text-sm">Attached Resources / Templates</h5>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                        {activeChapter.content.assessmentSection.resources.map(res => (
                                                            <a key={res.id} href={res.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-3 bg-white rounded border border-purple-200 hover:border-purple-300 transition">
                                                                <div className={`p-1.5 rounded ${res.type === 'pdf' ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'}`}>
                                                                    {res.type === 'pdf' ? <FileText size={16} /> : <LinkIcon size={16} />}
                                                                </div>
                                                                <span className="text-sm font-medium text-purple-900 truncate">{res.title}</span>
                                                            </a>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        <div className="bg-white rounded-xl border border-slate-200 p-8 shadow-sm">
                                            <div className="mb-6">
                                                <div className="flex items-center justify-between mb-2">
                                                    <label className="block text-sm font-medium text-slate-700">Your Response</label>
                                                    {currentSubmission && (
                                                        <span className="px-2.5 py-0.5 rounded text-xs font-semibold bg-green-100 text-green-700">
                                                             {currentSubmission.graded ? `Graded: ${currentSubmission.score}/${activeChapter.content.assessmentSection.totalScore || 100}` : 'Submitted'}
                                                        </span>
                                                    )}
                                                </div>
                                                <textarea
                                                    value={assessmentText}
                                                    onChange={e => setAssessmentText(e.target.value)}
                                                    className="w-full p-4 border border-slate-300 rounded-lg outline-none focus:border-blue-500 min-h-[150px] resize-y text-slate-800"
                                                    placeholder="Type your answer here..."
                                                    disabled={currentSubmission?.graded}
                                                />
                                            </div>

                                            {currentSubmission?.graded && currentSubmission?.feedback && (
                                                <div className="mb-6 p-4 bg-blue-50 border border-blue-100 rounded-lg">
                                                    <label className="block text-xs font-bold text-blue-800 uppercase tracking-wider mb-2">Instructor Feedback</label>
                                                    <p className="text-sm text-blue-700 italic">{currentSubmission.feedback}</p>
                                                </div>
                                            )}

                                            <div className="mb-8">
                                                <label className="block text-sm font-medium text-slate-700 mb-2">Upload File (Optional)</label>
                                                {!currentSubmission?.graded && (
                                                    <input 
                                                        type="file" 
                                                        onChange={e => setAssessmentFile(e.target.files ? e.target.files[0] : null)}
                                                        className="block w-full text-sm text-slate-500
                                                            file:mr-4 file:py-2 file:px-4
                                                            file:rounded-full file:border-0
                                                            file:text-sm file:font-semibold
                                                            file:bg-blue-50 file:text-blue-700
                                                            hover:file:bg-blue-100"
                                                    />
                                                )}
                                                {currentSubmission?.fileUrl && (
                                                    <a href={currentSubmission.fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 mt-3 text-sm text-blue-600 hover:underline">
                                                        <LinkIcon size={14} /> View Previously Submitted File
                                                    </a>
                                                )}
                                            </div>

                                            <div className="flex justify-end border-t border-slate-100 pt-6">
                                                <button
                                                    onClick={handleAssessmentSubmit}
                                                    disabled={assessmentSubmitting || currentSubmission?.graded}
                                                    className="px-8 py-3 bg-purple-600 text-white rounded-lg hover:bg-purple-700 font-medium transition shadow-lg hover:shadow-xl disabled:opacity-50 flex items-center gap-2"
                                                >
                                                    {assessmentSubmitting && <Loader2 size={16} className="animate-spin" />}
                                                    {currentSubmission ? 'Update Submission' : 'Submit Assessment'}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Bottom Navigation */}
                                <div className="mt-16 pt-8 border-t border-slate-200">
                                    {!codingPassed && <p className="mb-4 text-sm text-slate-600">Pass the coding assessment to complete this chapter and continue.</p>}
                                    {nextChapter ? (
                                        <div className="flex justify-end">
                                            {((completedChapters.includes(activeChapter.id) || (!activeChapter.content?.mcqSection || quizPassed || completedQuizzes.includes(activeChapter.id))) && 
                                                (!activeChapter.content?.assessmentSection || !!currentSubmission)
                                            ) && (
                                                <button
                                                    onClick={handleNext}
                                                    disabled={!codingPassed}
                                                    className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium flex items-center gap-2 disabled:opacity-50"
                                                >
                                                    Next: {nextChapter.title}
                                                    <ChevronLeft size={20} className="rotate-180" />
                                                </button>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="flex justify-end">
                                            <button
                                                onClick={handleFinishCourseClick}
                                                disabled={!codingPassed}
                                                className="px-6 py-3 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition font-medium flex items-center gap-2 shadow-lg disabled:opacity-50"
                                            >
                                                Finish Course
                                                <CheckCircle size={20} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="text-center py-20">
                                <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-400">
                                    <FileText size={32} />
                                </div>
                                <h3 className="text-xl font-bold text-slate-900 mb-2">No Content Selected</h3>
                                <p className="text-slate-500">Select a chapter from the sidebar to start learning.</p>
                            </div>
                        )}
                    </div>
                </main>
            </div>
        </div>
    );
}
