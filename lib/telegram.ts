/** Alert to the owner. Never throws: a Telegram problem must not break a booking. */
export async function notify(text: string) {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token || !chat) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } }),
    });
    if (!res.ok) console.error("Telegram alert failed:", res.status);
    return res.ok;
  } catch (e) {
    console.error("Telegram alert failed:", (e as Error).name);
    return false;
  }
}
