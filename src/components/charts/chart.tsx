"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/feedback";

/**
 * Charts are the heaviest part of the interface, so the chart library is
 * fetched only when a screen actually shows a chart.
 */
export const Chart = dynamic(() => import("./chart-impl").then((module) => module.ChartImpl), {
  ssr: false,
  loading: () => <Skeleton className="h-[220px] w-full rounded-xl" />
});
