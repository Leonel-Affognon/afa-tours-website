// Envoi SMTP minimal et fiable (Gmail, port 465 TLS), avec un message MIME construit à la main :
// objet encodé proprement (RFC 2047), version texte + version HTML encodées en base64.
// Remplace la bibliothèque denomailer, qui cassait les en-têtes des objets longs avec accents.

const enc = new TextEncoder(), dec = new TextDecoder();

const b64 = (s: string) => {
  const bytes = enc.encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const wrap76 = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");

// En-tête non ASCII -> mots encodés =?UTF-8?B?...?= de 45 octets max, repliés sur plusieurs lignes
export function encodeHeader(v: string) {
  if (/^[\x20-\x7E]*$/.test(v)) return v;
  const parts: string[] = [];
  let cur = "";
  for (const ch of v) {
    if (enc.encode(cur + ch).length > 45) { parts.push(cur); cur = ""; }
    cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.map((p) => "=?UTF-8?B?" + b64(p) + "?=").join("\r\n ");
}

export function buildMessage(o: { fromName: string; from: string; to: string[]; replyTo?: string; subject: string; text: string; html: string }) {
  const boundary = "afa_" + crypto.randomUUID().replace(/-/g, "");
  const domain = o.from.split("@")[1] || "gmail.com";
  const headers = [
    `From: ${encodeHeader(o.fromName)} <${o.from}>`,
    `To: ${o.to.join(", ")}`,
    o.replyTo ? `Reply-To: ${o.replyTo}` : "",
    `Subject: ${encodeHeader(o.subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].filter(Boolean).join("\r\n");
  const part = (type: string, body: string) =>
    `--${boundary}\r\nContent-Type: ${type}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(body))}`;
  return `${headers}\r\n\r\n${part("text/plain", o.text)}${part("text/html", o.html)}--${boundary}--\r\n`;
}

export async function smtpSend(o: { user: string; pass: string; fromName: string; to: string[]; replyTo?: string; subject: string; text: string; html: string }) {
  const conn = await Deno.connectTls({ hostname: "smtp.gmail.com", port: 465 });
  const buf = new Uint8Array(4096);
  let pending = "";
  const read = async (): Promise<string> => {
    // Lit une réponse SMTP complète (gère les réponses sur plusieurs lignes « 250-... »)
    while (true) {
      const lines = pending.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) { const out = lines.slice(0, i + 1).join("\n"); pending = lines.slice(i + 1).join("\r\n"); return out; }
      }
      const n = await conn.read(buf);
      if (n === null) throw new Error("connexion fermée");
      pending += dec.decode(buf.subarray(0, n));
    }
  };
  const cmd = async (line: string, expect: number) => {
    await conn.write(enc.encode(line + "\r\n"));
    const r = await read();
    if (!r.startsWith(String(expect))) throw new Error(`${line.split(" ")[0]} -> ${r.slice(0, 160)}`);
    return r;
  };
  try {
    const hello = await read();
    if (!hello.startsWith("220")) throw new Error("accueil -> " + hello.slice(0, 120));
    await cmd("EHLO afatours", 250);
    await cmd("AUTH LOGIN", 334);
    await cmd(btoa(o.user), 334);
    await cmd(btoa(o.pass), 235);
    await cmd(`MAIL FROM:<${o.user}>`, 250);
    for (const t of o.to) await cmd(`RCPT TO:<${t}>`, 250);
    await cmd("DATA", 354);
    const msg = buildMessage({ fromName: o.fromName, from: o.user, to: o.to, replyTo: o.replyTo, subject: o.subject, text: o.text, html: o.html });
    // Points en début de ligne doublés (règle SMTP), puis fin du message
    await cmd(msg.replace(/^\./gm, "..") + "\r\n.", 250);
    try { await cmd("QUIT", 221); } catch (_) {}
  } finally {
    try { conn.close(); } catch (_) {}
  }
}
