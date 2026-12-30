
import "dotenv/config";
import { argon2id } from "hash-wasm";
import { randomBytes } from "node:crypto";
import { prisma } from "../src/config/prisma";

const main = async () => {
    const name = process.env.ADMIN_NAME;
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;

    if (!name || !email || !password) {
        throw new Error("ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD are required");
    }

    if (password.length < 12) {
        throw new Error("Admin password must be at least 12 characters");
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });

    if (existingUser) {
        throw new Error("An account with this email already exists");
    }

    const hashedPassword = await argon2id({
        password,
        salt: randomBytes(16),
        parallelism: 4,
        iterations: 3,
        memorySize: 65536,
        hashLength: 32,
        outputType: "encoded"
    });

    const admin = await prisma.user.create({
        data: {
            name: name.trim(),
            email: normalizedEmail,
            password: hashedPassword,
            role: "Admin"
        },
        select: {
            id: true,
            name: true,
            email: true,
            role: true
        }
    });

    console.log("Admin account created:", admin);
};

main()
    .catch((error) => {
        console.error("Admin provisioning failed:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
