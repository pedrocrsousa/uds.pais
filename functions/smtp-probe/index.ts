// PROVA DE VIABILIDADE SMTP + estado do emissor. Função independente do resto do sistema.
// Só administradores (JWT verificado aqui, no servidor). Envia UM e-mail de teste e apenas
// para o endereço do próprio administrador autenticado (endereço autorizado).
// Ações: {"action":"probe"} envia o teste e regista o resultado; {"action":"health"} só informa.
// Não usa nem toca no SMTP do Supabase Auth (Magic Links).
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendMail, smtpConfig } from "../_shared/smtp.ts";
import { buildEmail } from "../_shared/email.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const srv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";

    const asUser = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const { data: u } = await asUser.auth.getUser();
    if (!u?.user) return json({ error: "Sem sessão" }, 401);

    const admin = createClient(url, srv);
    const { data: prof } = await admin.from("profiles").select("email, role, club_id").eq("id", u.user.id).single();
    if (!prof || !["admin", "owner"].includes(prof.role)) return json({ error: "Apenas administradores" }, 403);

    const body = await req.json().catch(() => ({}));
    const c = smtpConfig();

    if (body.action === "health") {
      return json({
        smtpSecretsPresent: c.configured,
        cronSecretPresent: !!Deno.env.get("NOTIFY_CRON_SECRET"),
        port: c.port,
        tlsImplicit: c.port === 465,
      });
    }

    if (body.action === "probe") {
      if (!prof.email) return json({ error: "O administrador não tem e-mail no perfil" }, 400);
      const { html, text } = buildEmail({
        title: "Teste de envio",
        body: "Este é um e-mail de teste do sistema de notificações do Espaço dos Pais.\nSe o recebeu, o emissor SMTP está a funcionar.",
        link: null,
      });
      const r = await sendMail({ to: prof.email, subject: "[Espaço dos Pais] Teste de envio", text, html });
      await admin.rpc("notification_probe_record", { p_club: prof.club_id, p_ok: r.result === "sent" });
      return json({ ok: r.result === "sent", result: r.result, error: r.result === "sent" ? undefined : (r as { error: string }).error });
    }

    return json({ error: "Ação desconhecida" }, 400);
  } catch (_e) {
    return json({ error: "Erro interno" }, 500);   // sem detalhes que possam conter dados sensíveis
  }
});
