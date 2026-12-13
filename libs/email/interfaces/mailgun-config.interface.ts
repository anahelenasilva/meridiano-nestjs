export interface MailgunConfig {
  apiKey: string | undefined;
  domain: string | undefined;
  /** `https://api.eu.mailgun.net` for EU domains; Mailgun's US endpoint when unset. */
  url?: string;
}
