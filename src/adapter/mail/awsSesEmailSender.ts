import { AwsClient } from "aws4fetch";

export type AwsSesCredentials = {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  from: string;
};

export async function sendAwsSesEmail(
  credentials: AwsSesCredentials,
  to: string,
  subject: string,
  text: string,
): Promise<void> {
  const client = new AwsClient({
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    region: credentials.region,
    service: "ses",
  });
  const response = await client.fetch(
    `https://email.${credentials.region}.amazonaws.com/v2/email/outbound-emails`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        FromEmailAddress: credentials.from,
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
