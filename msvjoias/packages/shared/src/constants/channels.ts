export const CHANNELS = ["whatsapp", "facebook"] as const;

export type Channel = (typeof CHANNELS)[number];
