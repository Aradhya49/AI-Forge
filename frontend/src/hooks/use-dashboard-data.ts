"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useAuth } from "@/context/auth-context";
import type { DashboardResponse } from "@/types";

interface State {
  data: DashboardResponse | null;
  error: string | null;
}

export function useDashboardData() {
  const { user } = useAuth();

  const [state, setState] = useState<State>({
    data: null,
    error: null,
  });

  const load = useCallback(async () => {
    if (!user) {
      setState({ data: null, error: null });
      return;
    }

    setState({ data: null, error: null });

    try {
      const data = await api.dashboard.get();
      setState({ data, error: null });
    } catch (error) {
      setState({
        data: null,
        error:
          error instanceof Error
            ? error.message
            : "The dashboard could not be loaded.",
      });
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  return {
    ...state,
    isLoading: state.data === null && state.error === null,
    reload: load,
  };
}