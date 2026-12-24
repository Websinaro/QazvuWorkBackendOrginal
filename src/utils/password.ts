import argon2 from "argon2";
import { randomBytes } from "crypto";

const OPTIONS = {
    type: argon2.argon2id as 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1
};

let dummyHash: Promise<string> | undefined;

export const hashPassword = (password: string) => argon2.hash(password, OPTIONS);

export const verifyPassword = async (
    hash: string | undefined,
    password: string
) => {
    if (!hash) {
        dummyHash ??= hashPassword(randomBytes(32).toString("hex"));
        await argon2.verify(await dummyHash, password);
        return false;
    }

    return argon2.verify(hash, password);
};
