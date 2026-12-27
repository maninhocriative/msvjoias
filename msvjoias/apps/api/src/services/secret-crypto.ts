/**
 * Cifragem dos segredos do API Hub.
 *
 * AES-GCM com chave derivada da SECRETS_MASTER_KEY do ambiente do Worker.
 * O valor em texto puro nunca toca o banco: o D1 guarda iv + ciphertext em base64.
 */

const ITERACOES = 100_000;
const SAL = new TextEncoder().encode("msvjoias/api-hub/v1");

async function derivarChave(masterKey: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(masterKey),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: SAL, iterations: ITERACOES, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function paraBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function deBase64(texto: string): Uint8Array {
  const bin = atob(texto);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function cifrar(masterKey: string, valor: string): Promise<string> {
  const chave = await derivarChave(masterKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chave, new TextEncoder().encode(valor)),
  );
  const junto = new Uint8Array(iv.length + cifrado.length);
  junto.set(iv, 0);
  junto.set(cifrado, iv.length);
  return paraBase64(junto);
}

export async function decifrar(masterKey: string, pacote: string): Promise<string> {
  const bytes = deBase64(pacote);
  const iv = bytes.slice(0, 12);
  const cifrado = bytes.slice(12);
  const chave = await derivarChave(masterKey);
  const aberto = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, chave, cifrado);
  return new TextDecoder().decode(aberto);
}

/** Ultimos caracteres, para a tela mostrar mascarado sem decifrar. */
export function dica(valor: string): string {
  const v = valor.trim();
  if (v.length <= 4) return "";
  return v.slice(-4);
}
