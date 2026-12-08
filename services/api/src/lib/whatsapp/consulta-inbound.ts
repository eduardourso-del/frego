/** Who to answer when this webhook is a Consulta on Frego's number. */
export function fregoConsultaSender(input: {
  phoneNumberId: string | null | undefined;
  fregoPhoneNumberId: string | null | undefined;
  messages: Array<{ from?: string }> | null | undefined;
}): string | null {
  const configured = input.fregoPhoneNumberId?.trim();
  if (!configured || input.phoneNumberId !== configured) return null;
  const from = input.messages?.find((message) => message.from?.trim())?.from;
  return from?.trim() || null;
}
