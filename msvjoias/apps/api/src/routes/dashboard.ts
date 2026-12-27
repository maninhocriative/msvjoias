import { jsonResponse } from "../http/cors";
import { supabaseCount, supabaseGet } from "../services/supabase-rest";
import type { Env } from "../types";

export async function handleDashboard(env: Env): Promise<Response> {
  const [d1Metrics, legacyMetrics] = await Promise.all([loadD1Metrics(env), loadLegacyMetrics(env)]);

  const open = d1Metrics.openConversations + legacyMetrics.openConversations;
  const handoffTotal = d1Metrics.handoffTotal + legacyMetrics.handoffTotal;

  return jsonResponse({
    salesTodayCents: legacyMetrics.salesTodayCents,
    openConversations: open,
    waitingHuman: d1Metrics.waitingHuman + legacyMetrics.waitingHuman,
    aiActive: d1Metrics.aiActive + legacyMetrics.aiActive,
    paymentPending: d1Metrics.paymentPending + legacyMetrics.paymentPending,
    orderPending: d1Metrics.orderPending + legacyMetrics.orderPending,
    followupActive: d1Metrics.followupActive + legacyMetrics.followupActive,
    handoffRate: open > 0 ? Math.round((handoffTotal / open) * 100) : 0
  });
}

type DashboardData = {
  salesTodayCents: number;
  openConversations: number;
  waitingHuman: number;
  aiActive: number;
  paymentPending: number;
  orderPending: number;
  followupActive: number;
  handoffTotal: number;
};

async function loadD1Metrics(env: Env): Promise<DashboardData> {
  const row = await env.DB.prepare(
    `SELECT
      COUNT(*) AS open_conversations,
      SUM(CASE WHEN human_required = 1 THEN 1 ELSE 0 END) AS waiting_human,
      SUM(CASE WHEN automation_paused = 0 AND status = 'ai_active' THEN 1 ELSE 0 END) AS ai_active,
      SUM(CASE WHEN stage = 'payment_pending' THEN 1 ELSE 0 END) AS payment_pending,
      SUM(CASE WHEN stage IN ('order_building', 'order_created') THEN 1 ELSE 0 END) AS order_pending,
      SUM(CASE WHEN next_followup_at IS NOT NULL THEN 1 ELSE 0 END) AS followup_active,
      SUM(CASE WHEN human_takeover = 1 OR human_required = 1 THEN 1 ELSE 0 END) AS handoff_total
     FROM conversations
     WHERE status IS NULL OR status NOT IN ('finished', 'lost')`
  ).first<Record<string, number | null>>();

  return {
    salesTodayCents: 0,
    openConversations: Number(row?.open_conversations ?? 0),
    waitingHuman: Number(row?.waiting_human ?? 0),
    aiActive: Number(row?.ai_active ?? 0),
    paymentPending: Number(row?.payment_pending ?? 0),
    orderPending: Number(row?.order_pending ?? 0),
    followupActive: Number(row?.followup_active ?? 0),
    handoffTotal: Number(row?.handoff_total ?? 0)
  };
}

async function loadLegacyMetrics(env: Env): Promise<DashboardData> {
  const todayStart = getManausDayStartIso();
  const soldStatuses = ["completed", "done", "paid", "finalized", "vendido", "payment_confirmed"];

  const [
    crmOpen,
    alineOpen,
    crmHuman,
    alineHuman,
    aiActive,
    paymentPending,
    orderPending,
    followupActive,
    todayOrders
  ] = await Promise.all([
    supabaseCount(env, "/rest/v1/conversations?select=id&lead_status=not.in.(vendido,sem_interesse,perdido,finalizado)"),
    supabaseCount(env, "/rest/v1/aline_conversations?select=id&status=in.(active,human_takeover,paused)"),
    supabaseCount(env, "/rest/v1/conversations?select=id&lead_status=in.(humano,venda_iniciada,comprador)"),
    supabaseCount(env, "/rest/v1/aline_conversations?select=id&status=eq.human_takeover"),
    supabaseCount(env, "/rest/v1/aline_conversations?select=id&status=eq.active&active_agent=in.(aline,keila,kate,malu)"),
    supabaseCount(env, "/rest/v1/orders?select=id&status=in.(payment_pending,pending_payment,aguardando_pagamento)"),
    supabaseCount(env, "/rest/v1/orders?select=id&status=in.(pending,pending_human,in_progress,order_building,order_created)"),
    supabaseCount(env, "/rest/v1/aline_conversations?select=id&status=eq.active&followup_count=gt.0"),
    supabaseGet<Array<{ total_price?: number | string | null; status?: string | null }>>(
      env,
      `/rest/v1/orders?select=total_price,status&created_at=gte.${encodeURIComponent(todayStart)}&limit=1000`,
      []
    )
  ]);

  const salesTodayCents = todayOrders
    .filter((order) => soldStatuses.includes(String(order.status ?? "").toLowerCase()))
    .reduce((sum, order) => sum + Math.round(Number(order.total_price ?? 0) * 100), 0);

  const waitingHuman = crmHuman + alineHuman;

  return {
    salesTodayCents,
    openConversations: crmOpen + alineOpen,
    waitingHuman,
    aiActive,
    paymentPending,
    orderPending,
    followupActive,
    handoffTotal: waitingHuman
  };
}

function getManausDayStartIso(): string {
  const manausOffsetMs = 4 * 60 * 60 * 1000;
  const manausNow = new Date(Date.now() - manausOffsetMs);
  return new Date(
    Date.UTC(manausNow.getUTCFullYear(), manausNow.getUTCMonth(), manausNow.getUTCDate(), 4, 0, 0)
  ).toISOString();
}
