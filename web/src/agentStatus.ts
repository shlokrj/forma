import { useEffect, useState } from "react";
import { fetchAgentStatus, type AgentStatus } from "./api";

/** Whether a model is connected, and which. Null until it is known. */
export function useAgentStatus(): AgentStatus | null {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  useEffect(() => {
    let live = true;
    fetchAgentStatus().then(
      (s) => live && setStatus(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return status;
}
