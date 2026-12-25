import { checkRateLimit } from "@vercel/firewall";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FIELD_LENGTH = 200;
// Must match the "@vercel/firewall" rule in the Vercel dashboard. Until that rule exists, nothing is limited.
const RATE_LIMIT_ID = "subscribe";
const RATE_LIMIT_WINDOW_SECONDS = 600;
const SUBSCRIBE_ERROR = "No pudimos completar tu inscripción. Inténtalo de nuevo más tarde.";

function asTrimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  const body = req.body ?? {};
  // Honeypot: people never see this field, so answer bots as if it had worked.
  if (body.website) {
    return res.status(200).json({ success: true });
  }

  const name = asTrimmedString(body.name);
  const email = asTrimmedString(body.email);
  if (!name || name.length > MAX_FIELD_LENGTH || email.length > MAX_FIELD_LENGTH || !EMAIL_REGEX.test(email)) {
    return res.status(400).json({ message: "Escribe un nombre y un correo válidos" });
  }

  try {
    const { rateLimited } = await checkRateLimit(RATE_LIMIT_ID, { headers: req.headers, timeout: 2000 });
    if (rateLimited) {
      res.setHeader("Retry-After", String(RATE_LIMIT_WINDOW_SECONDS));
      return res.status(429).json({ message: "Demasiados intentos. Inténtalo de nuevo más tarde." });
    }
  } catch (error) {
    console.error("[subscribe] Rate limit check failed:", error.message);
    return res.status(503).json({ message: SUBSCRIBE_ERROR });
  }

  const apiKey = process.env.BREVO_API_KEY;
  const listId = parseInt(process.env.BREVO_LIST_ID, 10);

  try {
    const response = await fetch("https://api.brevo.com/v3/contacts", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        email,
        attributes: { FIRSTNAME: name },
        listIds: [listId],
        updateEnabled: true,
      }),
    });

    if (!response.ok) {
      console.error(`[subscribe] Brevo responded ${response.status}`);
      return res.status(502).json({ message: SUBSCRIBE_ERROR });
    }

    return res.status(200).json({ success: true });
  } catch {
    return res.status(500).json({ message: "Error interno del servidor" });
  }
}
