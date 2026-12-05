import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** AES-256-GCM helpers for encrypted integration credentials (e.g. the video server API key). */
function secret() {
  if (!process.env.NEXTAUTH_SECRET) throw new Error("NEXTAUTH_SECRET is required to store integration credentials.");
  return createHash("sha256").update(process.env.NEXTAUTH_SECRET).digest();
}
export function encryptWhatsAppKey(value: string) {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", secret(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(part => part.toString("base64")).join(".");
}
export class WhatsAppCredentialsError extends Error {
  constructor(){super("Saved integration credentials cannot be decrypted. Re-enter the video server API key in the video upload settings.");this.name="WhatsAppCredentialsError";}
}
export function decryptWhatsAppKey(value:unknown){
  try{
    if(typeof value!=="string"||value.length>8192)throw new Error();
    const parts=value.split(".");if(parts.length!==3||parts.some(part=>!part||!/^[A-Za-z0-9+/]+={0,2}$/.test(part)))throw new Error();
    const [iv,tag,data]=parts.map(part=>Buffer.from(part,"base64"));
    if(iv.length!==12||tag.length!==16||!data.length)throw new Error();
    const cipher=createDecipheriv("aes-256-gcm",secret(),iv);cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(data),cipher.final()]).toString("utf8");
  }catch{throw new WhatsAppCredentialsError();}
}
export function whatsAppKeyReadable(value:unknown){try{return Boolean(decryptWhatsAppKey(value));}catch{return false;}}
