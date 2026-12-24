import app from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { deleteExpiredSessions } from "./services/refresh-token.service";
import { describeError } from "./utils/errors";

const server = app.listen(env.port, (error?: Error) => {
    if (error) {
        console.error(`Server failed to start: ${describeError(error)}`);
        process.exit(1);
    }

    console.log(`QazvuWork API running on port ${env.port}`);
});

server.requestTimeout = 60 * 1000;
server.headersTimeout = 20 * 1000;

const cleanup = setInterval(() => {
    deleteExpiredSessions().catch((error) => {
        console.error(`Session cleanup failed: ${describeError(error)}`);
    });
}, 60 * 60 * 1000);

cleanup.unref();

const shutdown = () => {
    clearInterval(cleanup);
    setTimeout(() => process.exit(1), 10 * 1000).unref();

    server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
    });
};

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
