export const isBrevoConfigured = () => Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL);

export const sendPasswordResetEmail = async ({ to, name, resetUrl }) => {
  if (!isBrevoConfigured()) throw new Error("Password reset email is not configured");

  const safeName = String(name || "there").replace(/[<>]/g, "");
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": process.env.BREVO_API_KEY,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      sender: {
        email: process.env.BREVO_SENDER_EMAIL,
        name: process.env.BREVO_SENDER_NAME || "BasketTalk"
      },
      to: [{ email: to, name: safeName }],
      subject: "Reset your BasketTalk password",
      textContent: `Hi there,\n\nUse this link to reset your BasketTalk password. It expires in 30 minutes and can only be used once:\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      htmlContent: `<p>Hi there,</p><p>Use the link below to reset your BasketTalk password. It expires in 30 minutes and can only be used once.</p><p><a href="${resetUrl}">Reset my password</a></p><p>If you did not request this, you can ignore this email.</p>`
    }),
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Brevo email request failed (${response.status}): ${detail.slice(0, 300)}`);
  }
};
