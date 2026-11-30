import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

type Lead = {
  id: string;
  businessName: string;
  contactName: string;
  phone: string;
  status: string;
  assignedTo: string;
  followUpAt: string;
};

type Payment = {
  id: string;
  clientName: string;
  phone: string;
  amount: number;
  currency: string;
  status: string;
  assignedTo: string;
  nextDueDate: string;
};

type State = { leads: Lead[]; payments: Payment[] };
type ReminderLog = { soon: Record<string, number>; digestLeads: string; digestPays: string };

const LEADS_CHAT = "-5582407353";
const PAYMENTS_CHAT = "-5081395940";
const IST_OFFSET_MS = 330 * 60 * 1000;
const SOON_MS = 60 * 60 * 1000;
const DIGEST_HOUR_IST = 9;
const PRUNE_MS = 7 * 24 * 60 * 60 * 1000;
const DIGEST_CAP = 10;

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function digits(p: unknown): string {
  return String(p || "").replace(/\D/g, "");
}

function fmtWhen(ms: number): string {
  return new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function istDay(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

type Keyboard = { text: string; url: string }[][];

function waRow(name: string, phone: string): { text: string; url: string }[] | null {
  const d = digits(phone);
  if (!d) return null;
  return [{ text: "💬 WhatsApp " + clip(name || "client", 24), url: "https://wa.me/" + d }];
}

function personBlock(name: string, contact: string, phone: string): string {
  let s = `<b>${esc(name || "—")}</b>`;
  if (contact) s += ` — ${esc(contact)}`;
  if (phone) s += `\n📞 ${esc(phone)}  (tap to call)`;
  return s;
}

async function tgSend(chatId: string, text: string, keyboard?: Keyboard): Promise<void> {
  const token = Netlify.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (keyboard && keyboard.length) body.reply_markup = { inline_keyboard: keyboard };
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Telegram sendMessage failed ${r.status}: ${await r.text()}`);
}

function leadPing(l: Lead): string {
  let s = "⏰ <b>Lead follow-up due within 1 hour</b>\n";
  s += personBlock(l.businessName, l.contactName, l.phone);
  s += `\n🗓 ${fmtWhen(new Date(l.followUpAt).getTime())} IST`;
  if (l.assignedTo) s += ` · Owner: ${esc(l.assignedTo)}`;
  return s;
}

function payPing(p: Payment): string {
  let s = "⏰ <b>Payment due within 1 hour</b>\n";
  s += personBlock(p.clientName, "", p.phone);
  if (p.amount != null) s += `\n💰 ${esc(p.currency || "INR")} ${esc(p.amount)}`;
  s += `\n🗓 ${fmtWhen(new Date(p.nextDueDate).getTime())} IST`;
  if (p.assignedTo) s += ` · Owner: ${esc(p.assignedTo)}`;
  return s;
}

type DigestItem = { name: string; contact: string; phone: string; dueMs: number; extra: string };

function digestText(title: string, overdue: DigestItem[], today: DigestItem[]): string {
  let s = `📋 <b>${esc(title)}</b> — ${istDay(Date.now())}\n`;
  const render = (label: string, items: DigestItem[]) => {
    if (!items.length) return;
    s += `\n<b>${label}</b>\n`;
    items.slice(0, DIGEST_CAP).forEach((it, i) => {
      s += `${i + 1}. ${personBlock(it.name, it.contact, it.phone)}`;
      if (it.extra) s += ` · ${esc(it.extra)}`;
      s += `\n   🗓 ${fmtWhen(it.dueMs)} IST\n`;
    });
    if (items.length > DIGEST_CAP) s += `…and ${items.length - DIGEST_CAP} more\n`;
  };
  render("Overdue", overdue);
  render("Due today", today);
  return s;
}

export default async () => {
  const store = getStore({ name: "nexus-tracker", consistency: "strong" });
  const state = ((await store.get("state", { type: "json" })) as State | null) || { leads: [], payments: [] };
  const raw = ((await store.get("reminder-log", { type: "json" })) as Record<string, unknown> | null) || {};
  const log: ReminderLog = {
    soon: (raw.soon as Record<string, number>) || {},
    digestLeads: (raw.digestLeads as string) || (raw.digest as string) || "",
    digestPays: (raw.digestPays as string) || (raw.digest as string) || "",
  };

  const now = Date.now();
  const sent: string[] = [];
  const leads = state.leads || [];
  const payments = state.payments || [];

  for (const l of leads) {
    if (l.status === "won" || l.status === "lost" || !l.followUpAt) continue;
    const t = new Date(l.followUpAt).getTime();
    if (isNaN(t) || t < now || t - now > SOON_MS) continue; /* overdue items are covered by the morning digest only */
    const key = `lead:${l.id}:${l.followUpAt}`;
    if (log.soon[key]) continue;
    try {
      const kb = waRow(l.businessName, l.phone);
      await tgSend(LEADS_CHAT, leadPing(l), kb ? [kb] : undefined);
      log.soon[key] = now;
      sent.push(key);
    } catch (e) { console.error("lead ping failed", l.id, e); }
  }

  for (const p of payments) {
    if (p.status === "paused" || !p.nextDueDate) continue;
    const t = new Date(p.nextDueDate).getTime();
    if (isNaN(t) || t < now || t - now > SOON_MS) continue;
    const key = `pay:${p.id}:${p.nextDueDate}`;
    if (log.soon[key]) continue;
    try {
      const kb = waRow(p.clientName, p.phone);
      await tgSend(PAYMENTS_CHAT, payPing(p), kb ? [kb] : undefined);
      log.soon[key] = now;
      sent.push(key);
    } catch (e) { console.error("payment ping failed", p.id, e); }
  }

  const istNow = new Date(now + IST_OFFSET_MS);
  const dayKey = istNow.toISOString().slice(0, 10);
  if (istNow.getUTCHours() === DIGEST_HOUR_IST) {
    const byDue = (a: DigestItem, b: DigestItem) => a.dueMs - b.dueMs;
    const buckets = (items: DigestItem[]) => ({
      overdue: items.filter((x) => x.dueMs < now).sort(byDue),
      today: items.filter((x) => x.dueMs >= now && istDay(x.dueMs) === dayKey).sort(byDue),
    });
    const valid = (ms: number) => !isNaN(ms);
    const leadItems: DigestItem[] = leads
      .filter((l) => l.status !== "won" && l.status !== "lost" && l.followUpAt && valid(new Date(l.followUpAt).getTime()))
      .map((l) => ({
        name: l.businessName, contact: l.contactName, phone: l.phone,
        dueMs: new Date(l.followUpAt).getTime(),
        extra: l.assignedTo ? `Owner: ${l.assignedTo}` : "",
      }));
    const payItems: DigestItem[] = payments
      .filter((p) => p.status !== "paused" && p.nextDueDate && valid(new Date(p.nextDueDate).getTime()))
      .map((p) => ({
        name: p.clientName, contact: "", phone: p.phone,
        dueMs: new Date(p.nextDueDate).getTime(),
        extra: p.amount != null ? `${p.currency || "INR"} ${p.amount}` : "",
      }));

    const sendDigest = async (chatId: string, title: string, items: DigestItem[]) => {
      const { overdue, today } = buckets(items);
      if (!overdue.length && !today.length) return;
      const kb: Keyboard = [...overdue, ...today]
        .filter((x) => digits(x.phone)).slice(0, 8).map((x) => waRow(x.name, x.phone)!);
      await tgSend(chatId, digestText(title, overdue, today), kb.length ? kb : undefined);
    };

    if (log.digestLeads !== dayKey && leadItems.some((x) => x.dueMs < now || istDay(x.dueMs) === dayKey)) {
      try { await sendDigest(LEADS_CHAT, "Lead reminders", leadItems); log.digestLeads = dayKey; sent.push("digest:leads"); }
      catch (e) { console.error("leads digest failed", e); }
    }
    if (log.digestPays !== dayKey && payItems.some((x) => x.dueMs < now || istDay(x.dueMs) === dayKey)) {
      try { await sendDigest(PAYMENTS_CHAT, "Payment reminders", payItems); log.digestPays = dayKey; sent.push("digest:payments"); }
      catch (e) { console.error("payments digest failed", e); }
    }
  }

  for (const k of Object.keys(log.soon)) {
    if (now - log.soon[k] > PRUNE_MS) delete log.soon[k];
  }
  await store.setJSON("reminder-log", log);

  return new Response(`sent ${sent.length} reminder(s)`);
};

export const config: Config = {
  schedule: "30 * * * *",
};
