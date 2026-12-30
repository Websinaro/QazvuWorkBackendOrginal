import { argon2id, argon2Verify } from "hash-wasm";
import { randomBytes } from "node:crypto";
import { prisma } from "../config/prisma";

interface RegisterInput {
    name: string;
    email: string;
    password: string;
}

const hashPassword = async (password: string): Promise<string> => {
    return argon2id({
        password,
        salt: randomBytes(16),
        parallelism: 4,
        iterations: 3,
        memorySize: 65536,
        hashLength: 32,
        outputType: "encoded"
    }) as Promise<string>;
};

const verifyPassword = async (
    password: string,
    hash: string
): Promise<boolean> => {
    return argon2Verify({
        password,
        hash
    });
};

export const registerUser = async (input: RegisterInput) => {
    const { name, email, password } = input;

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });

    if (existingUser) {
        throw new Error("EMAIL_ALREADY_REGISTERED");
    }

    const hashedPassword = await hashPassword(password);

    const user = await prisma.user.create({
        data: {
            name: name.trim(),
            email: normalizedEmail,
            password: hashedPassword
        },
        select: {
            id: true,
            name: true,
            email: true,
            role: true,
            createdAt: true
        }
    });

    return user;
};

export const loginUser = async (
    email: string,
    password: string
) => {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });

    if (!user) {
        throw new Error("INVALID_CREDENTIALS");
    }

    const isPasswordValid = await verifyPassword(
        password,
        user.password
    );

    if (!isPasswordValid) {
        throw new Error("INVALID_CREDENTIALS");
    }

    return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
    };
};
