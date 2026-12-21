// EMISSOR: envia os e-mails pendentes da fila (notification_outbox).
// Chamada pelo Supabase Cron (pg_net) com o cabeçalho x-notify-secret.
// A lógica de PREPARAR notificações está na base de dados; esta função só envia
// (por isso o emissor pode ser substituído sem reescrever o sistema).
// Regras: limite diário e reserva para Magic Links são impostos na função SQL notification_claim_batch;
// resultado incerto nunca é repetido automaticamente; erros sem dados pessoais.
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendMail } from "../_shared/smtp.ts";
import { buildEmail, buildLink } from "../_shared/email.ts";

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  const secret = Deno.env.get("NOTIFY_CRON_SECRET") ?? "";
  const given = req.headers.get("x-notify-secret") ?? "";
  if (!secret || !safeEqual(given, secret)) return new Response("unauthorized", { status: 401 });

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: batch, error } = await admin.rpc("notification_claim_batch", { p_limit: 20 });
    if (error) return json({ ok: false, step: "claim" }, 500);

    let sent = 0, failed = 0, uncertain = 0;
    for (const row of batch ?? []) {
      const link = buildLink(row.site_url, row.target);
      const { html, text } = buildEmail({ title: row.subject, body: row.body_text, link });
      const r = await sendMail({ to: row.email, subject: `[Espaço dos Pais] ${row.subject}`, text, html });
      await admin.rpc("notification_mark_result", {
        p_id: row.id,
        p_result: r.result,
        p_error: r.result === "sent" ? null : (r as { error: string }).error,
      });
      if (r.result === "sent") sent++; else if (r.result === "failed") failed++; else uncertain++;
      await sleep(1200);   // ritmo moderado
    }
    return json({ ok: true, claimed: (batch ?? []).length, sent, failed, uncertain });
  } catch (_e) {
    return json({ ok: false, step: "run" }, 500);
  }
});
