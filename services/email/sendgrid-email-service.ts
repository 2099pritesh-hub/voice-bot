import sgMail from "@sendgrid/mail";

export class SendGridEmailService {
  constructor(
    apiKey: string | undefined,
    private readonly fromEmail: string | undefined
  ) {
    if (apiKey) {
      sgMail.setApiKey(apiKey);
    }
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    if (!this.fromEmail) {
      return;
    }

    await sgMail.send({
      to,
      from: this.fromEmail,
      subject,
      text
    });
  }
}
