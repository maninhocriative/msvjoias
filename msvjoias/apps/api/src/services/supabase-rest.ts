import type { AgentRoutingDecision } from "@msvjoias/shared";
import type { Env } from "../types";

type DecisionLogInput = {
  conversationId: string;
  messageId: string;
  decision: AgentRoutingDecision;
  previousAgent: string | null;
  stageBefore: string | null;
  responsePreview?: string | null;
};

export async function insertAgentDecisionLog(env: Env, input: DecisionLogInput): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;

  const payload = {
    conversation_id: input.conversationId,
    message_id: input.messageId,
    agent_selected: input.decision.selectedAgent,
    previous_agent: input.previousAgent,
    stage_before: input.stageBefore,
    stage_after: input.decision.stage,
    decision_reason: input.decision.reason,
    confidence: input.decision.confidence,
    tools_called: [],
    catalog_products_used: [],
    memory_used: [],
    handoff_decision: input.decision.handoff ?? null,
    response_preview: input.responsePreview ?? null
  };

  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/agent_decision_logs`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "content-type": "application/json",
      prefer: "return=minimal"
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Supabase decision log failed with status ${response.status}`);
  }
}

export async function supabaseGet<T>(env: Env, path: string, fallback: T): Promise<T> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return fallback;

  const response = await fetch(`${env.SUPABASE_URL}${path}`, {
    headers: supabaseHeaders(env)
  });

  if (!response.ok) return fallback;
  return response.json() as Promise<T>;
}

export async function supabasePost<T>(env: Env, path: string, payload: unknown, fallback: T): Promise<T> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return fallback;

  const response = await fetch(`${env.SUPABASE_URL}${path}`, {
    method: "POST",
    headers: {
      ...supabaseHeaders(env),
      "content-type": "application/json",
      prefer: "return=representation"
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const details = await response.text().catch(() => "");
    throw new Error(`Supabase insert failed with status ${response.status}: ${details}`);
  }

  return response.json() as Promise<T>;
}

export async function supabaseCount(env: Env, path: string): Promise<number> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return 0;

  const separator = path.includes("?") ? "&" : "?";
  const response = await fetch(`${env.SUPABASE_URL}${path}${separator}limit=1`, {
    headers: {
      ...supabaseHeaders(env),
      prefer: "count=exact"
    }
  });

  if (!response.ok) return 0;

  const contentRange = response.headers.get("content-range");
  const total = contentRange?.split("/")[1];
  return total && total !== "*" ? Number(total) || 0 : 0;
}

function supabaseHeaders(env: Env): HeadersInit {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
  };
}
