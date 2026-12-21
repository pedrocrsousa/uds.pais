// Modelo de e-mail simples, adaptado a telemóveis, em português de Portugal.
// Contém apenas o essencial (sem dados pessoais desnecessários) e um link para o site.

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// target: {tab, game?, item?, bday?} -> https://site/?go=tab:id (o site lê o parâmetro "go")
export function buildLink(siteUrl: string | null, target: Record<string, string> | null): string | null {
  if (!siteUrl || !/^https:\/\//.test(siteUrl)) return null;
  try {
    const u = new URL(siteUrl);
    const t = target?.tab;
    if (t) u.searchParams.set("go", `${t}:${target?.game ?? target?.item ?? target?.bday ?? ""}`);
    return u.toString();
  } catch (_) {
    return null;
  }
}

export function buildEmail(o: { title: string; body: string; link: string | null }) {
  const paras = o.body.split(/\n+/).map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join("");
  const btn = o.link
    ? `<p style="margin:18px 0 0"><a href="${esc(o.link)}" style="display:inline-block;background:#1d6fd1;color:#fff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:600">Abrir no Espaço dos Pais</a></p>`
    : "";
  const html = `<!doctype html><html lang="pt-PT"><body style="margin:0;background:#f5f6f8;font-family:system-ui,-apple-system,Segoe UI,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:16px">
<div style="background:#fff;border-radius:14px;padding:20px;color:#1b1f24;font-size:16px;line-height:1.45">
<h2 style="margin:0 0 12px;font-size:18px">${esc(o.title)}</h2>${paras}${btn}</div>
<p style="color:#667085;font-size:12px;margin:12px 4px">Recebe este e-mail porque ativou esta notificação no Espaço dos Pais. Pode alterar as preferências no seu Perfil.</p>
</div></body></html>`;
  const text = `${o.title}\n\n${o.body}\n${o.link ? `\nAbrir: ${o.link}\n` : ""}\nPode alterar as preferências de notificações no seu Perfil.`;
  return { html, text };
}
