import "dotenv/config";
import { PrismaClient } from "./generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL!
});

const prisma = new PrismaClient({ adapter });

async function main() {
    const user = await prisma.user.findUnique({
        where: {
            email: "professional1@example.com"
        },
        select: {
            email: true,
            password: true
        }
    });

    if (!user) {
        console.log("User not found");
        return;
    }

    console.log("Email:", user.email);
    console.log(
        "Stored as Argon2id:",
        user.password.startsWith("$argon2id$")
    );
}

main()
    .catch(console.error)
    .finally(() => prisma.$disconnect());
