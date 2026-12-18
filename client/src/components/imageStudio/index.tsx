/**
 * Image Studio, loaded only when it opens:
 *
 *   {open && <ImageStudio source={fileOrUrl} title="Edit the logo" onSave={save} onClose={close} />}
 */
import { Suspense, lazy } from "react";
import type { ImageStudioProps } from "./ImageStudio";

const Studio = lazy(() => import("./ImageStudio"));

export default function ImageStudio(props: ImageStudioProps) {
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[9000] grid place-items-center bg-white dark:bg-panel-dark" aria-busy="true" role="status" aria-label="Opening the Image Studio">
          <div className="h-1/2 w-2/3 animate-pulse rounded-2xl bg-gray-200 dark:bg-white/10" />
        </div>
      }
    >
      <Studio {...props} />
    </Suspense>
  );
}

export type { ImageStudioDestination, ImageStudioExtraTool, ImageStudioProps, ImageStudioResult } from "./ImageStudio";
