"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { queryClientInstance } from "@/lib/query-client";
import { AuthProvider } from "@/lib/AuthContext";
import CourseAssistant from "@/components/courses/CourseAssistant";

export function Providers({ children }: { children: React.ReactNode }) {
    return (
        <QueryClientProvider client={queryClientInstance}>
            <AuthProvider>
                {children}
                <CourseAssistant />
            </AuthProvider>
        </QueryClientProvider>
    );
}
