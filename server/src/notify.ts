/**
 * Aviso de cada pedido nuevo de la tienda a los dueños: correo (Resend) y WhatsApp (CallMeBot).
 * Cada canal se activa solo si están sus variables en Render; si un aviso falla, el pedido NO se cae
 * (se anota en el registro del servidor y listo).
 *   RESEND_API_KEY + ORDER_NOTIFY_EMAIL (+ RESEND_FROM opcional)  → correo
 *   CALLMEBOT_PHONE + CALLMEBOT_APIKEY                            → WhatsApp
 *   TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID                         → Telegram
 */

export interface OrderNotice { subject: string; text: string }
export type Notifier = { name: string; send: (n: OrderNotice) => Promise<void> };

type FetchFn = typeof fetch;

async function check(res: Response, what: string) {
  if (!res.ok) throw new Error(`${what} respondió ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
}

export function resendNotifier(apiKey: string, to: string, from = 'Girasol <onboarding@resend.dev>', f: FetchFn = fetch): Notifier {
  return {
    name: 'correo',
    send: async (n) => {
      const res = await f('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject: n.subject, text: n.text }),
        signal: AbortSignal.timeout(10_000),
      });
      await check(res, 'Resend');
    },
  };
}

export function callmebotNotifier(phone: string, apiKey: string, f: FetchFn = fetch): Notifier {
  const digits = phone.replace(/\D/g, '');
  const full = digits.length === 10 ? `57${digits}` : digits;
  return {
    name: 'whatsapp',
    send: async (n) => {
      const url = `https://api.callmebot.com/whatsapp.php?phone=${full}&apikey=${encodeURIComponent(apiKey)}&text=${encodeURIComponent(n.text)}`;
      const res = await f(url, { signal: AbortSignal.timeout(15_000) });
      await check(res, 'CallMeBot');
    },
  };
}

export function telegramNotifier(token: string, chatId: string, f: FetchFn = fetch): Notifier {
  return {
    name: 'telegram',
    send: async (n) => {
      const res = await f(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: n.text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10_000),
      });
      await check(res, 'Telegram');
    },
  };
}

export function notifiersFromEnv(env: NodeJS.ProcessEnv): Notifier[] {
  const list: Notifier[] = [];
  if (env.RESEND_API_KEY && env.ORDER_NOTIFY_EMAIL) list.push(resendNotifier(env.RESEND_API_KEY, env.ORDER_NOTIFY_EMAIL, env.RESEND_FROM || undefined));
  if (env.CALLMEBOT_PHONE && env.CALLMEBOT_APIKEY) list.push(callmebotNotifier(env.CALLMEBOT_PHONE, env.CALLMEBOT_APIKEY));
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) list.push(telegramNotifier(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID));
  return list;
}

/** Envía por todos los canales sin esperar a que el cliente vea su pedido; nunca lanza error. */
export function sendAll(notifiers: Notifier[], n: OrderNotice, log: (msg: string) => void): Promise<void> {
  return Promise.all(notifiers.map((x) => x.send(n).catch((e) => log(`Aviso de pedido por ${x.name} falló: ${e?.message ?? e}`)))).then(() => {});
}
