export default {
  async email(message, env) {
    const res = await fetch(env.INBOX_URL, {
      method: 'POST',
      headers: {
        'content-type': 'message/rfc822',
        authorization: `Bearer ${env.INBOUND_SECRET}`,
        'x-envelope-from': message.from,
        'x-envelope-to': message.to
      },
      body: await new Response(message.raw).arrayBuffer()
    });
    if (!res.ok) message.setReject(`Mailbox refused the message (${res.status})`);
  }
};
