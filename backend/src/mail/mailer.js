// Sends the sign-in codes by email through Brevo (the same service the shop uses). The key comes only from the environment.
// Without a key the mailer is "off": sending throws, and the sign-in code step is switched off too (see config.js).
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

export function createMailer({ apiKey, from, fromName, fetchImpl = fetch, url = BREVO_URL }) {
  return {
    enabled: Boolean(apiKey && from),
    async send({ to, subject, text }) {
      if (!apiKey || !from) throw new Error('Email is not set up.');
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { email: from, name: fromName }, to: [{ email: to }], subject, textContent: text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`The email service answered ${response.status}.`);
    },
  };
}
