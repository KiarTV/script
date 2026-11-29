// Layout and copy from docs/design/macros-studio-mockup.html (list view).
// "Write a new macro", "Stop all" and the extra nav links arrive in Phase 1.

export function MacroList() {
  return (
    <div className="flex min-h-screen flex-col">
      <nav
        aria-label="Main"
        className="flex min-h-[60px] flex-wrap items-center gap-6 border-b border-border bg-surface px-10"
      >
        <span className="font-heading text-lg font-extrabold">Macro tool</span>
        <a
          href="#"
          aria-current="page"
          className="flex min-h-11 items-center rounded-lg bg-lens-soft px-3 text-[15px] font-bold text-lens-ink no-underline"
        >
          Macros
        </a>
      </nav>

      <main className="mx-auto box-border flex w-full max-w-[1440px] flex-1 flex-wrap items-start gap-8 px-10 pt-8 pb-9">
        <section aria-label="Your macros" className="flex min-w-0 flex-[999_1_600px] flex-col gap-[18px]">
          <header className="flex flex-col gap-1.5">
            <h1 className="m-0 font-heading text-[44px] leading-none font-extrabold tracking-[-0.02em]">Macros</h1>
            <p className="m-0 text-base text-muted">Click a macro to open it in the editor.</p>
          </header>

          <div className="rounded-2xl border-2 border-dashed border-off bg-surface px-[22px] py-10 text-center">
            <p className="m-0 font-heading text-[23px] font-semibold">No macros yet.</p>
            <p className="m-0 mt-2 text-[15px] text-muted">Macros you write show up here as a sentence you can read.</p>
          </div>
        </section>

        <aside aria-label="Controls" className="flex min-w-0 flex-[1_1_260px] flex-col gap-4">
          <p className="m-0 text-sm text-muted">Nothing is running.</p>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-[18px] text-sm">
            <h2 className="m-0 font-heading text-[17px] font-bold">How to read a macro</h2>
            <div className="flex items-center gap-2.5">
              <span className="rounded-full border-2 border-lens bg-lens-soft px-2.5 py-px font-mono text-[13px] text-lens-ink">
                picture
              </span>
              a picture it looks for
            </div>
            <div className="flex items-center gap-2.5">
              <mark className="rounded bg-highlight px-1.5 font-bold text-ink">text</mark>
              text it reads off the screen
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-bold underline decoration-ink decoration-dotted decoration-2 underline-offset-[5px]">
                place
              </span>
              where on screen it looks
            </div>
            <div className="flex items-center gap-2.5">
              <kbd className="rounded-[5px] border-2 border-b-[3px] border-ink px-1.5 py-px font-mono text-[13px]">Key</kbd>
              a key you press
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
