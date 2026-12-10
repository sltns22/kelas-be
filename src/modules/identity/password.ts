import argon2 from 'argon2';

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/** Hash palsu agar waktu respons sama, baik pengguna ada maupun tidak. */
export function verifyAgainstDummy(plain: string): Promise<boolean> {
  dummyHash ??= hashPassword('kata-sandi-palsu-untuk-menyamakan-waktu');
  return dummyHash.then((hash) => verifyPassword(hash, plain));
}
