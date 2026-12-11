import { Badge } from "@/shared/ui/badge";

const environmentLabel = "개발 환경";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-20 sm:px-10">
      <h1 lang="en" className="text-4xl font-semibold tracking-tight sm:text-5xl">
        Treadmill Arena
      </h1>
      <Badge
        aria-label={environmentLabel}
        className="mt-4"
        role="status"
        variant="secondary"
      >
        {environmentLabel}
      </Badge>
    </main>
  );
}
