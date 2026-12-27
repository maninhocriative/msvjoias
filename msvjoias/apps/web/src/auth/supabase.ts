import { createClient } from "@supabase/supabase-js";

const FALLBACK_URL = "https://ahbjwpkpxqqrpvpzmqwa.supabase.co";
const FALLBACK_ANON_KEY = "sb_publishable__r5yCFwX9MUS5WZnM-93MQ_nCto_G-5";

const url = import.meta.env.VITE_SUPABASE_URL || FALLBACK_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || FALLBACK_ANON_KEY;

export const isAuthConfigured = Boolean(url && anonKey);
export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
