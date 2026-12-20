import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Breadcrumb, type Crumb } from "./Breadcrumb";

/**
 * The top of every app-shell page (CODE_RUNNER_PLAN.md §6.1): breadcrumb,
 * title, a short description or meta chips, and the actions — one primary
 * action at most, on the right.
 */
export const PageHeader: React.FC<{
  title: React.ReactNode;
  breadcrumb?: Crumb[];
  /** A round back button before the title: where it goes, and how it is announced. */
  back?: { to: string; label: string };
  icon?: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}> = ({ title, breadcrumb, back, icon, description, meta, actions, className = "" }) => (
  <header className={`flex flex-wrap items-start justify-between gap-3 ${className}`}>
    <div className="min-w-0">
      {breadcrumb && breadcrumb.length > 0 && <Breadcrumb items={breadcrumb} className="mb-1" />}
      <h1 className="flex items-center gap-2 text-xl font-bold text-text-primary-light dark:text-text-primary-dark md:text-2xl">
        {back && (
          <Link
            to={back.to}
            aria-label={back.label}
            title={back.label}
            data-testid="page-back"
            className="-ml-1 grid h-9 w-9 flex-none place-items-center rounded-full border border-gray-200 text-text-secondary-light transition-colors hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-panel-line dark:text-text-secondary-dark dark:hover:border-blue-400/60 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
        {icon}
        <span className="min-w-0 truncate">{title}</span>
      </h1>
      {description && <p className="mt-1 text-sm text-text-secondary-light dark:text-text-secondary-dark">{description}</p>}
      {meta && <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div>}
    </div>
    {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export default PageHeader;
