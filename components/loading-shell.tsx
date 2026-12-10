import { PageLoader } from "@/components/page-loader";

/** Public route loading: the shared BK PageLoader (no skeleton blocks). */
export function PublicLoadingShell() {
  return <PageLoader full/>;
}
