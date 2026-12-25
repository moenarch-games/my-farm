import type { ReactNode } from "react";

/** Full-page screen for everything before the Farm is on screen. Styled in index.html. */
export function BootScreen({
  title = "My Farm",
  label,
  loading = false,
  children,
}: {
  title?: string;
  label?: string;
  loading?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="boot-screen">
      <section className="boot-screen__panel" aria-label={label ?? title}>
        <h1>{title}</h1>
        {children}
        {loading ? <div className="boot-screen__bar" aria-hidden="true" /> : null}
      </section>
    </main>
  );
}
