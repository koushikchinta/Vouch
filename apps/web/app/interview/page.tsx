import { Suspense } from "react";
import { LiveInterview } from "@/components/live-interview";
export default function InterviewPage() {
  return (
    <Suspense fallback={<main>Preparing your interview room…</main>}>
      <LiveInterview />
    </Suspense>
  );
}
