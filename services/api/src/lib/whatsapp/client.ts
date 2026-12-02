import { graphBase } from './meta-oauth.js';

export type TemplateSendInput = {
  accessToken: string;
  phoneNumberId: string;
  toE164: string;
  templateName: string;
  languageCode: string;
  bodyParams: string[];
};

function digitsOnlyPhone(e164: string): string {
  return e164.replace(/\D/g, '');
}

export async function sendWhatsAppList(input: {
  accessToken: string;
  phoneNumberId: string;
  toE164: string;
  body: string;
  button: string;
  section?: string;
  rows: Array<{ id: string; title: string; description?: string }>;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const to = digitsOnlyPhone(input.toE164);
  if (to.length < 10) return { ok: false, error: 'invalid_phone' };
  if (input.rows.length < 1 || input.rows.length > 10) {
    return { ok: false, error: 'invalid_list' };
  }
  try {
    const res = await fetch(`${graphBase()}/${input.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: input.body.slice(0, 1024) },
          action: {
            button: input.button.slice(0, 20),
            sections: [
              {
                title: (input.section ?? 'Clubes').slice(0, 24),
                rows: input.rows.map((row) => ({
                  id: row.id.slice(0, 200),
                  title: row.title.slice(0, 24),
                  ...(row.description
                    ? { description: row.description.slice(0, 72) }
                    : {}),
                })),
              },
            ],
          },
        },
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, error: body.error?.message ?? `meta_${res.status}` };
    }
    return { ok: true, messageId: body.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'network_error',
    };
  }
}

export async function sendWhatsAppText(input: {
  accessToken: string;
  phoneNumberId: string;
  toE164: string;
  body: string;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const to = digitsOnlyPhone(input.toE164);
  if (to.length < 10) return { ok: false, error: 'invalid_phone' };
  try {
    const res = await fetch(`${graphBase()}/${input.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: {
          body: input.body.slice(0, 4096),
          preview_url: input.body.includes('https://'),
        },
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, error: body.error?.message ?? `meta_${res.status}` };
    }
    return { ok: true, messageId: body.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'network_error',
    };
  }
}

export async function sendWhatsAppImage(input: {
  accessToken: string;
  phoneNumberId: string;
  toE164: string;
  png: Buffer;
  caption: string;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const to = digitsOnlyPhone(input.toE164);
  if (to.length < 10) return { ok: false, error: 'invalid_phone' };
  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', 'image/png');
    form.append(
      'file',
      new Blob([new Uint8Array(input.png)], { type: 'image/png' }),
      'codigo.png',
    );
    const uploaded = await fetch(`${graphBase()}/${input.phoneNumberId}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${input.accessToken}` },
      body: form,
    });
    const media = (await uploaded.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!uploaded.ok || !media.id) {
      return { ok: false, error: media.error?.message ?? `meta_${uploaded.status}` };
    }
    const res = await fetch(`${graphBase()}/${input.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'image',
        image: { id: media.id, caption: input.caption.slice(0, 1024) },
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, error: body.error?.message ?? `meta_${res.status}` };
    }
    return { ok: true, messageId: body.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'network_error',
    };
  }
}

export async function sendWhatsAppCta(input: {
  accessToken: string;
  phoneNumberId: string;
  toE164: string;
  body: string;
  button: string;
  url: string;
  imageUrl?: string | null;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const to = digitsOnlyPhone(input.toE164);
  if (to.length < 10) return { ok: false, error: 'invalid_phone' };
  if (input.body.length > 1024) return { ok: false, error: 'body_too_long' };
  try {
    const res = await fetch(`${graphBase()}/${input.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'interactive',
        interactive: {
          type: 'cta_url',
          ...(input.imageUrl
            ? { header: { type: 'image', image: { link: input.imageUrl } } }
            : {}),
          body: { text: input.body },
          action: {
            name: 'cta_url',
            parameters: {
              display_text: input.button.slice(0, 20),
              url: input.url,
            },
          },
        },
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, error: body.error?.message ?? `meta_${res.status}` };
    }
    return { ok: true, messageId: body.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'network_error',
    };
  }
}

export async function sendWhatsAppTemplate(
  input: TemplateSendInput,
): Promise<{
  ok: boolean;
  error?: string;
  errorCode?: number;
  errorSubcode?: number;
  messageId?: string;
}> {
  const to = digitsOnlyPhone(input.toE164);
  if (to.length < 10) {
    return { ok: false, error: 'invalid_phone' };
  }

  const payload = {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: input.templateName,
      language: { code: input.languageCode },
      components: [
        {
          type: 'body',
          parameters: input.bodyParams.map((text) => ({
            type: 'text',
            text: text.slice(0, 1024),
          })),
        },
      ],
    },
  };

  try {
    const res = await fetch(
      `${graphBase()}/${input.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
    );
    const body = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number; error_subcode?: number };
    };
    if (!res.ok) {
      return {
        ok: false,
        error:
          body.error?.message ??
          `meta_${res.status}:${JSON.stringify(body).slice(0, 300)}`,
        errorCode: body.error?.code,
        errorSubcode: body.error?.error_subcode,
      };
    }
    return { ok: true, messageId: body.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'network_error',
    };
  }
}
