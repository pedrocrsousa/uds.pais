// Emissor SMTP independente (conta Google dedicada). NÃO usa o SMTP do Supabase Auth.
// As credenciais vêm SÓ dos segredos da Edge Function (Deno.env). Nunca são registadas.
//
// Segredos necessários (definidos por si, no painel ou com "supabase secrets set"):
//   SMTP_USER       endereço da conta dedicada
//   SMTP_PASS       palavra-passe de APLICAÇÃO de 16 caracteres (não a palavra-passe normal)
//   SMTP_HOST       opcional (por omissão smtp.gmail.com)
//   SMTP_PORT       opcional (por omissão 465 — TLS implícito)
//   SMTP_FROM_NAME  opcional (por omissão "Espaço dos Pais")
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

export type Mail = { to: string; subject: string; text: string; html: string };
export type SendResult =
  | { result: "sent" }
  | { result: "failed"; error: string }      // falha certa, antes de o servidor aceitar a mensagem
  | { result: "uncertain"; error: string };  // resultado desconhecido: NÃO se repete automaticamente

export function smtpConfig() {
  const user = Deno.env.get("SMTP_USER") ?? "";
  const pass = Deno.env.get("SMTP_PASS") ?? "";
  return {
    host: Deno.env.get("SMTP_HOST") ?? "smtp.gmail.com",
    port: Number(Deno.env.get("SMTP_PORT") ?? "465"),
    user,
    pass,
    fromName: Deno.env.get("SMTP_FROM_NAME") ?? "Espaço dos Pais",
    configured: user !== "" && pass !== "",
  };
}

function scrub(msg: string, secrets: string[]): string {
  let out = String(msg ?? "");
  for (const s of secrets) if (s) out = out.split(s).join("[oculto]");
  return out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, "[e-mail]").slice(0, 180);
}

// Erros que acontecem ANTES de a mensagem ser aceite (ligação, TLS, autenticação) => falha certa.
const DEFINITE = [/ECONNREFUSED/i, /ENOTFOUND/i, /connection refused/i, /unable to connect/i,
  /certificate/i, /invalid credentials/i, /authentication/i, /\b53[45]\b/, /\b5\.7\.8\b/,
  /not permitted/i, /permission denied/i, /blocked/i];

export async function sendMail(mail: Mail): Promise<SendResult> {
  const c = smtpConfig();
  if (!c.configured) return { result: "failed", error: "SMTP não configurado nos segredos da função" };
  const client = new SMTPClient({
    connection: { hostname: c.host, port: c.port, tls: c.port === 465, auth: { username: c.user, password: c.pass } },
  });
  try {
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("TIMEOUT")), 25000));
    await Promise.race([
      client.send({ from: `${c.fromName} <${c.user}>`, to: mail.to, subject: mail.subject, content: mail.text, html: mail.html }),
      timeout,
    ]);
    try { await client.close(); } catch (_) { /* ignorar */ }
    return { result: "sent" };
  } catch (e) {
    try { await client.close(); } catch (_) { /* ignorar */ }
    const msg = scrub((e as Error)?.message ?? String(e), [c.pass, c.user]);
    if (/TIMEOUT/.test(msg)) return { result: "uncertain", error: "tempo esgotado: envio por confirmar" };
    if (DEFINITE.some((r) => r.test(msg))) return { result: "failed", error: msg };
    return { result: "uncertain", error: msg };   // na dúvida, nunca repetir sozinho
  }
}
