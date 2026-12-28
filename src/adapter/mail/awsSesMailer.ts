import { AwsClient } from "aws4fetch";
import type { Mailer } from "../../domain/usecase/adapter-interface/mailer";

export class AwsSesMailer implements Mailer {
  constructor(
    private readonly region: string,
    private readonly accessKeyId: string,
    private readonly secretAccessKey: string,
    private readonly from: string,
  ) {}

  isAvailable(): boolean {
    return true;
  }

  sendUserInvitation(to: string, url: string): Promise<void> {
    return this.send(
      to,
      "改修依頼管理への招待",
      `次の URL からアカウントを登録してください（7 日間有効）。\n${url}`,
    );
  }

  sendPasswordReset(to: string, url: string): Promise<void> {
    return this.send(
      to,
      "パスワードの再設定",
      `次の URL からパスワードを再設定してください（1 時間有効）。\n${url}`,
    );
  }

  sendDraftFailure(
    to: string,
    input: { changeRequestId: string; url: string },
  ): Promise<void> {
    return this.send(
      to,
      "改修依頼の下書き作成に失敗しました",
      `${input.changeRequestId}\n${input.url}`,
    );
  }

  private async send(to: string, subject: string, text: string): Promise<void> {
    const client = new AwsClient({
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      region: this.region,
      service: "ses",
    });
    const response = await client.fetch(
      `https://email.${this.region}.amazonaws.com/v2/email/outbound-emails`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          FromEmailAddress: this.from,
          Destination: { ToAddresses: [to] },
          Content: {
            Simple: {
              Subject: { Data: subject },
              Body: { Text: { Data: text } },
            },
          },
        }),
      },
    );
    if (!response.ok) throw new Error(`SES request failed: ${response.status}`);
  }
}
