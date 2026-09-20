import { formatAmount, formatDateTime } from "@/lib/format";
import { Badge } from "./ui";

export interface EventRowData {
  id: string;
  appName: string;
  packageName: string;
  title: string | null;
  text: string;
  postedAt: Date;
  isTest: boolean;
  amount: number | null;
  currency: string | null;
  reference: string | null;
  senderName: string | null;
  color: string | null;
}

/** A captured notification as the panel shows it: colour stripe, app, optional amount, and the untouched text. */
export function EventRow({ e, compact }: { e: EventRowData; compact?: boolean }) {
  const color = e.color ?? "#c4ccd4";
  return (
    <div className="stub grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 ps-3" style={{ ["--stub-color" as string]: color }}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex size-6 items-center justify-center rounded-full font-display text-xs font-bold text-white" style={{ background: color }}>
            {e.appName.slice(0, 1)}
          </span>
          <span className="text-sm font-semibold">{e.appName}</span>
          {e.isTest && <Badge tone="neutral">تجريبي</Badge>}
          {e.amount !== null && e.amount !== undefined && <span className="amount text-lg font-semibold">{formatAmount(e.amount, e.currency ?? "YER")}</span>}
          {e.reference && <span className="font-mono text-xs text-muted ltr">{e.reference}</span>}
        </div>
        {e.title && <div className="mt-1 text-sm font-medium">{e.title}</div>}
        <p className={`mt-0.5 whitespace-pre-wrap text-sm leading-relaxed ${compact ? "line-clamp-2" : ""}`}>{e.text}</p>
      </div>
      <span className="tnum whitespace-nowrap text-xs text-muted">{formatDateTime(e.postedAt)}</span>
    </div>
  );
}
