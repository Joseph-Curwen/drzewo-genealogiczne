/** Widać od razu po kliknięciu pozycji menu, zanim serwer odpowie — bez tego strona wyglądała na „zawieszoną”. */
export default function Loading() {
  return (
    <div className="flex flex-1 items-center justify-center gap-3 px-4 py-24 text-sm text-muted" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-accent motion-reduce:animate-none" aria-hidden="true" />
      Wczytywanie…
    </div>
  );
}
