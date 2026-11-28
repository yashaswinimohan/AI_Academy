import CodePlayground from "@/components/CodePlayground";
import DashboardLayout from "@/components/DashboardLayout";

export default function PlaygroundPage() {
    return (
        <DashboardLayout>
            <div className="mx-auto max-w-7xl">
                <CodePlayground />
            </div>
        </DashboardLayout>
    );
}
