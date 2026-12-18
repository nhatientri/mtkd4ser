import type { ReactNode } from "react";

/** The red box for a failed request; role="alert" so screen readers announce it. */
export function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      {children}
    </div>
  );
}
