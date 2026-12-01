"use client";

import { useCallback, useEffect, useState } from "react";
import { getDemoDashboardData } from "@/lib/demo-data";
import type { DashboardData } from "@/types";

interface State {
  data: DashboardData | null;
  error: string | null;
}

/**
 * Phase 1A: returns clearly labelled demo data.
 * Integration: replace the body of `load` with calls to api.projects.list() and the
 * (not yet defined) approvals / agent-activity endpoints, keeping the same return shape.
 */
export function useDashboardData() {
  const [state, setState] = useState<State>({ data: null, error: null });

  const load = useCallback(() => {
    setState({ data: null, error: null });
    try {
      setState({ data: getDemoDashboardData(), error: null });
    } catch {
      setState({ data: null, error: "The dashboard could not be loaded." });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, isLoading: state.data === null && state.error === null, reload: load };
}
