import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

const key = 'monthwise.account.v1';
export type Account = { username: string; name: string; salt: string; verifier: string };

async function derive(password: string, salt: Uint8Array) {
  return bytesToHex(await pbkdf2Async(sha256, password, salt, { c: 600000, dkLen: 32, asyncTick: 10 }));
}

export async function getAccount(): Promise<Account | null> {
  const saved = await SecureStore.getItemAsync(key);
  return saved ? JSON.parse(saved) : null;
}

export async function saveAccount(account: Account) {
  await SecureStore.setItemAsync(key, JSON.stringify(account));
}

export async function createAccount(name: string, username: string, password: string) {
  const salt = await getRandomBytesAsync(16);
  const account = { name, username, salt: bytesToHex(salt), verifier: await derive(password, salt) };
  await saveAccount(account);
  return account;
}

export async function verifyAccount(account: Account, username: string, password: string) {
  const candidate = await derive(password, hexToBytes(account.salt));
  let difference = candidate.length ^ account.verifier.length;
  for (let index = 0; index < candidate.length; index++) {
    difference |= candidate.charCodeAt(index) ^ account.verifier.charCodeAt(index);
  }
  return difference === 0 && account.username === username;
}
