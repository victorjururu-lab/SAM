import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="h-dvh w-screen bg-sam-canvas text-sam-ink-primary flex items-center justify-center p-6">
      <div className="max-w-sm w-full rounded-sam-xl bg-sam-elevated border border-sam-border p-6 text-center space-y-3 shadow-sam-float">
        <p className="text-xs font-semibold uppercase tracking-wider text-sam-ink-muted">
          Página não encontrada
        </p>
        <h1 className="text-lg font-semibold">Esse endereço não existe no SAM</h1>
        <p className="text-sm text-sam-ink-secondary">
          Confira o link digitado ou volte para abrir o seu caderno principal.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center px-4 py-2 rounded-sam-md bg-sam-accent text-white text-sm font-medium hover:opacity-90 transition-opacity"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </main>
  );
}
